import logging

import httpx

from app.core.config import get_settings

logger = logging.getLogger(__name__)


async def send_incident_alert(
    incident_id: int,
    service_name: str,
    severity: str,
    title: str,
    summary: str | None = None,
) -> None:
    """Send optional Discord or Slack webhook notification when a new incident is detected."""
    settings = get_settings()
    text = (
        f"🚨 **CrashLens Incident #{incident_id}** [{severity.upper()}]\n"
        f"**Service:** `{service_name}`\n"
        f"**Error:** {title}"
    )
    if summary:
        text += f"\n**AI Diagnosis:** {summary}"

    async with httpx.AsyncClient(timeout=5.0) as client:
        if settings.discord_webhook_url:
            try:
                await client.post(settings.discord_webhook_url, json={"content": text})
            except Exception as exc:
                logger.warning("Discord webhook failed: %s", exc)

        if settings.slack_webhook_url:
            try:
                await client.post(settings.slack_webhook_url, json={"text": text})
            except Exception as exc:
                logger.warning("Slack webhook failed: %s", exc)
