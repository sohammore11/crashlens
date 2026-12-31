from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field


class LogIngestRequest(BaseModel):
    service_name: str = Field(..., min_length=1, max_length=120, examples=["checkout-api"])
    environment: str = Field(default="production", max_length=50)
    level: str = Field(default="ERROR", max_length=20)
    error_type: str = Field(default="UnhandledException", max_length=120)
    message: str = Field(..., min_length=1)
    stack_trace: str = Field(..., min_length=1)
    commit_sha: str | None = Field(default=None, max_length=64)
    github_repo: str | None = Field(default=None, max_length=255)
    severity: Literal["critical", "high", "medium", "low"] = "high"
    metadata: dict[str, Any] | None = None
    auto_analyze: bool = True


class LogIngestResponse(BaseModel):
    log_id: int
    incident_id: int
    is_new_incident: bool
    similarity_score: float
    occurrence_count: int
    message: str


class AnalysisReportOut(BaseModel):
    id: int
    incident_id: int
    provider: str
    model: str
    suspect_commit_sha: str | None
    suspect_file: str | None
    root_cause_summary: str
    plain_english_explanation: str
    suggested_fix: str
    confidence: float
    latency_ms: int
    created_at: datetime

    model_config = {"from_attributes": True}


class LogEventOut(BaseModel):
    id: int
    service_name: str
    environment: str
    level: str
    message: str
    stack_trace: str
    similarity_score: float
    commit_sha: str | None
    created_at: datetime

    model_config = {"from_attributes": True}


class IncidentOut(BaseModel):
    id: int
    service_name: str
    environment: str
    error_type: str
    title: str
    severity: str
    status: str
    occurrence_count: int
    github_repo: str | None
    first_seen_at: datetime
    last_seen_at: datetime
    analysis: AnalysisReportOut | None = None

    model_config = {"from_attributes": True}


class IncidentDetailOut(IncidentOut):
    normalized_signature: str
    logs: list[LogEventOut] = []


class IncidentStatusUpdate(BaseModel):
    status: Literal["open", "investigating", "resolved"]


class StatsOverviewOut(BaseModel):
    total_logs: int
    total_incidents: int
    open_incidents: int
    resolved_incidents: int
    deduplication_rate_pct: float
    avg_analysis_latency_ms: float
    severity_breakdown: dict[str, int]
    recent_timeline: list[dict[str, Any]]
