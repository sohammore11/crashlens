import os
import random
import traceback
import uuid
import httpx
from fastapi import FastAPI, HTTPException

CRASHLENS_URL = os.getenv("CRASHLENS_URL", "http://localhost:8000/api/v1/logs")

app = FastAPI(title="ShopFast Demo Service (CrashLens Client)")


async def report_crash(exc: Exception, service_name: str, severity: str = "high") -> dict:
    tb = traceback.format_exc()
    payload = {
        "service_name": service_name,
        "environment": "production",
        "level": "ERROR",
        "error_type": type(exc).__name__,
        "message": f"{exc} (request_id={uuid.uuid4()})",
        "stack_trace": tb,
        "commit_sha": "a1b2c3d",
        "severity": severity,
        "metadata": {"region": random.choice(["ap-south-1", "us-east-1"])},
        "auto_analyze": True,
    }
    async with httpx.AsyncClient(timeout=5.0) as client:
        resp = await client.post(CRASHLENS_URL, json=payload)
        resp.raise_for_status()
        return resp.json()


@app.get("/health")
def health():
    return {"status": "ok", "service": "shopfast-demo"}


@app.post("/simulate/division-bug")
async def trigger_division_bug():
    """Simulates a classic checkout discount division-by-zero bug."""
    try:
        cart_items = 0
        total_price = 1499.0
        _avg = total_price / cart_items
    except Exception as exc:
        result = await report_crash(exc, service_name="checkout-api", severity="critical")
        raise HTTPException(status_code=500, detail={"crash_reported": result}) from exc


@app.post("/simulate/keyerror-bug")
async def trigger_keyerror_bug():
    """Simulates a missing webhook payload key in payment verification."""
    try:
        webhook_payload = {"event": "payment.captured", "amount": 49900}
        _customer_email = webhook_payload["customer"]["email"]
    except Exception as exc:
        result = await report_crash(exc, service_name="payment-webhook", severity="high")
        raise HTTPException(status_code=500, detail={"crash_reported": result}) from exc


@app.post("/simulate/timeout-bug")
async def trigger_timeout_bug():
    """Simulates an upstream Redis/DB timeout under load."""
    try:
        raise TimeoutError(
            f"Connection to postgres-primary timed out after 5000ms for order #{random.randint(1000, 9999)}"
        )
    except Exception as exc:
        result = await report_crash(exc, service_name="inventory-service", severity="high")
        raise HTTPException(status_code=500, detail={"crash_reported": result}) from exc
