from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db
from app.main import app

engine = create_engine(
    "sqlite://",
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)
TestingSessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)


def override_get_db():
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()


app.dependency_overrides[get_db] = override_get_db
Base.metadata.create_all(bind=engine)
client = TestClient(app)


def test_health_endpoint():
    resp = client.get("/health")
    assert resp.status_code == 200
    assert resp.json()["status"] == "ok"


def test_log_ingestion_clustering_and_analysis():
    payload_1 = {
        "service_name": "billing-api",
        "environment": "production",
        "error_type": "ZeroDivisionError",
        "message": "division by zero for invoice 1001",
        "stack_trace": 'File "/app/billing.py", line 34, in apply_discount\n    return total / qty',
        "severity": "critical",
        "auto_analyze": False,
    }
    r1 = client.post("/api/v1/logs", json=payload_1)
    assert r1.status_code == 201
    d1 = r1.json()
    assert d1["is_new_incident"] is True
    assert d1["occurrence_count"] == 1

    # Second similar error should cluster into the same incident
    payload_2 = {**payload_1, "message": "division by zero for invoice 2045"}
    r2 = client.post("/api/v1/logs", json=payload_2)
    assert r2.status_code == 201
    d2 = r2.json()
    assert d2["is_new_incident"] is False
    assert d2["incident_id"] == d1["incident_id"]
    assert d2["occurrence_count"] == 2

    # Trigger AI Detective analysis
    r_analyze = client.post(f"/api/v1/incidents/{d1['incident_id']}/analyze")
    assert r_analyze.status_code == 200
    report = r_analyze.json()
    assert "division by zero" in report["root_cause_summary"].lower()
    assert report["suspect_file"] == "/app/billing.py:34"

    # Update status to resolved
    r_status = client.patch(
        f"/api/v1/incidents/{d1['incident_id']}/status",
        json={"status": "resolved"},
    )
    assert r_status.status_code == 200
    assert r_status.json()["status"] == "resolved"

    # Check stats
    r_stats = client.get("/api/v1/stats")
    assert r_stats.status_code == 200
    stats = r_stats.json()
    assert stats["total_logs"] >= 2
    assert stats["deduplication_rate_pct"] > 0
