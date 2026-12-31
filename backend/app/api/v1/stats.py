from collections import defaultdict

from fastapi import APIRouter, Depends
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.incident import AnalysisReport, Incident, LogEvent
from app.schemas.incident import StatsOverviewOut

router = APIRouter(prefix="/stats", tags=["stats"])


@router.get("", response_model=StatsOverviewOut)
def get_stats(db: Session = Depends(get_db)) -> StatsOverviewOut:
    total_logs = db.query(func.count(LogEvent.id)).scalar() or 0
    total_incidents = db.query(func.count(Incident.id)).scalar() or 0
    open_incidents = (
        db.query(func.count(Incident.id)).filter(Incident.status != "resolved").scalar() or 0
    )
    resolved_incidents = (
        db.query(func.count(Incident.id)).filter(Incident.status == "resolved").scalar() or 0
    )

    dedup_rate = 0.0
    if total_logs > 0:
        dedup_rate = round(((total_logs - total_incidents) / total_logs) * 100.0, 1)

    avg_latency = db.query(func.avg(AnalysisReport.latency_ms)).scalar() or 0.0

    severity_rows = (
        db.query(Incident.severity, func.count(Incident.id))
        .group_by(Incident.severity)
        .all()
    )
    severity_breakdown = {"critical": 0, "high": 0, "medium": 0, "low": 0}
    for sev, count in severity_rows:
        severity_breakdown[sev] = count

    recent_logs = (
        db.query(LogEvent.created_at)
        .order_by(LogEvent.created_at.desc())
        .limit(200)
        .all()
    )
    buckets: dict[str, int] = defaultdict(int)
    for (ts,) in recent_logs:
        label = ts.strftime("%H:%M")
        buckets[label] += 1

    timeline = [{"time": k, "logs": v} for k, v in sorted(buckets.items())][-12:]

    return StatsOverviewOut(
        total_logs=total_logs,
        total_incidents=total_incidents,
        open_incidents=open_incidents,
        resolved_incidents=resolved_incidents,
        deduplication_rate_pct=dedup_rate,
        avg_analysis_latency_ms=round(float(avg_latency), 1),
        severity_breakdown=severity_breakdown,
        recent_timeline=timeline,
    )
