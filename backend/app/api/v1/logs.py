import json
import logging
from datetime import UTC, datetime

from fastapi import APIRouter, BackgroundTasks, Depends, status
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import SessionLocal, get_db
from app.models.incident import AnalysisReport, Incident, LogEvent
from app.schemas.incident import LogIngestRequest, LogIngestResponse
from app.services.clustering import find_matching_incident
from app.services.github_service import fetch_recent_commits
from app.services.llm_detective import analyze_incident
from app.services.notifier import send_incident_alert

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/logs", tags=["logs"])


async def _run_background_analysis(incident_id: int) -> None:
    """Run GitHub commit lookup + AI detective + webhook alert in a fresh DB session."""
    db = SessionLocal()
    try:
        incident = db.query(Incident).filter(Incident.id == incident_id).first()
        if not incident:
            return

        latest_log = (
            db.query(LogEvent)
            .filter(LogEvent.incident_id == incident_id)
            .order_by(LogEvent.id.desc())
            .first()
        )
        if not latest_log:
            return

        commits = await fetch_recent_commits(incident.github_repo)
        result = await analyze_incident(
            service_name=incident.service_name,
            error_type=incident.error_type,
            message=latest_log.message,
            stack_trace=latest_log.stack_trace,
            commits=commits,
        )

        existing = db.query(AnalysisReport).filter(AnalysisReport.incident_id == incident_id).first()
        if existing:
            existing.provider = result.provider
            existing.model = result.model
            existing.suspect_commit_sha = result.suspect_commit_sha
            existing.suspect_file = result.suspect_file
            existing.root_cause_summary = result.root_cause_summary
            existing.plain_english_explanation = result.plain_english_explanation
            existing.suggested_fix = result.suggested_fix
            existing.confidence = result.confidence
            existing.latency_ms = result.latency_ms
        else:
            db.add(
                AnalysisReport(
                    incident_id=incident_id,
                    provider=result.provider,
                    model=result.model,
                    suspect_commit_sha=result.suspect_commit_sha,
                    suspect_file=result.suspect_file,
                    root_cause_summary=result.root_cause_summary,
                    plain_english_explanation=result.plain_english_explanation,
                    suggested_fix=result.suggested_fix,
                    confidence=result.confidence,
                    latency_ms=result.latency_ms,
                )
            )
        db.commit()

        await send_incident_alert(
            incident_id=incident.id,
            service_name=incident.service_name,
            severity=incident.severity,
            title=incident.title,
            summary=result.root_cause_summary,
        )
    except Exception as exc:
        logger.exception("Background analysis failed for incident %s: %s", incident_id, exc)
    finally:
        db.close()


@router.post("", response_model=LogIngestResponse, status_code=status.HTTP_201_CREATED)
def ingest_log(
    payload: LogIngestRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
) -> LogIngestResponse:
    settings = get_settings()
    candidates = (
        db.query(Incident)
        .filter(Incident.service_name == payload.service_name)
        .order_by(Incident.last_seen_at.desc())
        .limit(100)
        .all()
    )

    match = find_matching_incident(
        service_name=payload.service_name,
        error_type=payload.error_type,
        message=payload.message,
        stack_trace=payload.stack_trace,
        candidates=candidates,
        threshold=settings.cluster_similarity_threshold,
    )

    now = datetime.now(UTC)
    is_new = match.incident is None

    if is_new:
        title = f"{payload.error_type}: {payload.message[:140]}"
        incident = Incident(
            service_name=payload.service_name,
            environment=payload.environment,
            error_type=payload.error_type,
            title=title,
            normalized_signature=match.normalized_text,
            fingerprint=match.fingerprint,
            severity=payload.severity,
            status="open",
            occurrence_count=1,
            github_repo=payload.github_repo or settings.default_github_repo or None,
            first_seen_at=now,
            last_seen_at=now,
        )
        db.add(incident)
        db.flush()
    else:
        incident = match.incident
        assert incident is not None
        incident.occurrence_count += 1
        incident.last_seen_at = now
        if incident.status == "resolved":
            incident.status = "open"

    log_event = LogEvent(
        incident_id=incident.id,
        service_name=payload.service_name,
        environment=payload.environment,
        level=payload.level,
        message=payload.message,
        stack_trace=payload.stack_trace,
        normalized_text=match.normalized_text,
        similarity_score=1.0 if is_new else match.similarity,
        commit_sha=payload.commit_sha,
        metadata_json=json.dumps(payload.metadata) if payload.metadata else None,
        created_at=now,
    )
    db.add(log_event)
    db.commit()
    db.refresh(log_event)
    db.refresh(incident)

    if is_new and payload.auto_analyze:
        background_tasks.add_task(_run_background_analysis, incident.id)

    return LogIngestResponse(
        log_id=log_event.id,
        incident_id=incident.id,
        is_new_incident=is_new,
        similarity_score=log_event.similarity_score,
        occurrence_count=incident.occurrence_count,
        message="Created new incident and queued AI analysis" if is_new else "Clustered into existing incident",
    )
