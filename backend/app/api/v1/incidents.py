from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session, joinedload

from app.core.database import get_db
from app.models.incident import AnalysisReport, Incident, LogEvent
from app.schemas.incident import (
    AnalysisReportOut,
    IncidentDetailOut,
    IncidentOut,
    IncidentStatusUpdate,
)
from app.services.github_service import fetch_recent_commits
from app.services.llm_detective import analyze_incident

router = APIRouter(prefix="/incidents", tags=["incidents"])


@router.get("", response_model=list[IncidentOut])
def list_incidents(
    status_filter: str | None = Query(default=None, alias="status"),
    service_name: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
) -> list[Incident]:
    query = db.query(Incident).options(joinedload(Incident.analysis))
    if status_filter:
        query = query.filter(Incident.status == status_filter)
    if service_name:
        query = query.filter(Incident.service_name == service_name)
    return query.order_by(Incident.last_seen_at.desc()).limit(limit).all()


@router.get("/{incident_id}", response_model=IncidentDetailOut)
def get_incident(incident_id: int, db: Session = Depends(get_db)) -> IncidentDetailOut:
    incident = (
        db.query(Incident)
        .options(joinedload(Incident.analysis))
        .filter(Incident.id == incident_id)
        .first()
    )
    if not incident:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Incident not found")

    recent_logs = (
        db.query(LogEvent)
        .filter(LogEvent.incident_id == incident_id)
        .order_by(LogEvent.created_at.desc())
        .limit(25)
        .all()
    )
    return IncidentDetailOut(
        id=incident.id,
        service_name=incident.service_name,
        environment=incident.environment,
        error_type=incident.error_type,
        title=incident.title,
        severity=incident.severity,
        status=incident.status,
        occurrence_count=incident.occurrence_count,
        github_repo=incident.github_repo,
        first_seen_at=incident.first_seen_at,
        last_seen_at=incident.last_seen_at,
        analysis=incident.analysis,
        normalized_signature=incident.normalized_signature,
        logs=recent_logs,
    )


@router.patch("/{incident_id}/status", response_model=IncidentOut)
def update_incident_status(
    incident_id: int,
    payload: IncidentStatusUpdate,
    db: Session = Depends(get_db),
) -> Incident:
    incident = (
        db.query(Incident)
        .options(joinedload(Incident.analysis))
        .filter(Incident.id == incident_id)
        .first()
    )
    if not incident:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Incident not found")
    incident.status = payload.status
    db.commit()
    db.refresh(incident)
    return incident


@router.post("/{incident_id}/analyze", response_model=AnalysisReportOut)
async def trigger_analysis(incident_id: int, db: Session = Depends(get_db)) -> AnalysisReport:
    incident = db.query(Incident).filter(Incident.id == incident_id).first()
    if not incident:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Incident not found")

    latest_log = (
        db.query(LogEvent)
        .filter(LogEvent.incident_id == incident_id)
        .order_by(LogEvent.id.desc())
        .first()
    )
    if not latest_log:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Incident has no logs")

    commits = await fetch_recent_commits(incident.github_repo)
    result = await analyze_incident(
        service_name=incident.service_name,
        error_type=incident.error_type,
        message=latest_log.message,
        stack_trace=latest_log.stack_trace,
        commits=commits,
    )

    report = db.query(AnalysisReport).filter(AnalysisReport.incident_id == incident_id).first()
    if report:
        report.provider = result.provider
        report.model = result.model
        report.suspect_commit_sha = result.suspect_commit_sha
        report.suspect_file = result.suspect_file
        report.root_cause_summary = result.root_cause_summary
        report.plain_english_explanation = result.plain_english_explanation
        report.suggested_fix = result.suggested_fix
        report.confidence = result.confidence
        report.latency_ms = result.latency_ms
    else:
        report = AnalysisReport(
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
        db.add(report)

    db.commit()
    db.refresh(report)
    return report
