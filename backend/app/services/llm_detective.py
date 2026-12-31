import json
import logging
import re
import time
from dataclasses import dataclass

import httpx

from app.core.config import get_settings
from app.services.github_service import CommitInfo

logger = logging.getLogger(__name__)

_FILE_LINE_RE = re.compile(r'File "([^"]+)", line (\d+)')


@dataclass
class DetectiveResult:
    provider: str
    model: str
    suspect_commit_sha: str | None
    suspect_file: str | None
    root_cause_summary: str
    plain_english_explanation: str
    suggested_fix: str
    confidence: float
    latency_ms: int


def _extract_suspect_file(stack_trace: str) -> str | None:
    matches = _FILE_LINE_RE.findall(stack_trace)
    if not matches:
        return None
    # Prefer application files over site-packages
    for filepath, line_no in reversed(matches):
        if "site-packages" not in filepath:
            return f"{filepath}:{line_no}"
    filepath, line_no = matches[-1]
    return f"{filepath}:{line_no}"


def _heuristic_analysis(
    service_name: str,
    error_type: str,
    message: str,
    stack_trace: str,
    commits: list[CommitInfo],
    elapsed_ms: int,
) -> DetectiveResult:
    suspect_file = _extract_suspect_file(stack_trace)
    suspect_sha = commits[0].sha if commits else None
    lower_msg = f"{error_type} {message} {stack_trace}".lower()

    if "zerodivision" in lower_msg or "division by zero" in lower_msg:
        summary = "Division by zero when computing discount/rate with empty or zero denominator."
        explanation = (
            f"In `{service_name}`, a calculation tried to divide by `0` "
            "(for example, `item_count = 0` or `total_qty = 0` when cart/batch is empty). "
            "There was no guard check before the division."
        )
        fix = (
            "if denominator == 0:\n"
            "    return 0.0  # or raise HTTPException(status_code=400, detail='Quantity must be > 0')"
        )
        confidence = 0.93
    elif "keyerror" in lower_msg or "attributeerror" in lower_msg or "nonetype" in lower_msg:
        summary = f"Missing key or None value accessed without defensive check ({error_type})."
        explanation = (
            f"The `{service_name}` handler assumed a dictionary key or nested object was always present, "
            "but received `None` or a payload missing that field."
        )
        fix = (
            "value = payload.get('expected_key')\n"
            "if value is None:\n"
            "    raise HTTPException(status_code=422, detail='Missing required field')"
        )
        confidence = 0.89
    elif "timeout" in lower_msg or "connection" in lower_msg or "operationalerror" in lower_msg:
        summary = "Upstream database or external API timeout without retry/circuit-breaker."
        explanation = (
            f"`{service_name}` timed out waiting on an external dependency or DB connection pool. "
            "Under load, synchronous calls without timeouts/retries cascade into 500 errors."
        )
        fix = (
            "async with httpx.AsyncClient(timeout=5.0) as client:\n"
            "    # Add bounded timeout + exponential backoff retry (max 2 retries)"
        )
        confidence = 0.86
    else:
        summary = f"Unhandled {error_type} in {service_name}: {message[:120]}"
        explanation = (
            f"`{service_name}` threw `{error_type}` (`{message[:160]}`). "
            f"The stack trace points to `{suspect_file or 'application handler'}`."
        )
        fix = (
            "try:\n"
            "    # Validate inputs using Pydantic before processing\n"
            "except ValueError as exc:\n"
            "    raise HTTPException(status_code=400, detail=str(exc))"
        )
        confidence = 0.78

    if commits:
        touched = ", ".join(commits[0].files_changed[:2]) or "repo files"
        explanation += (
            f" Most recent commit `{commits[0].sha}` ({commits[0].message}) touched `{touched}`."
        )

    return DetectiveResult(
        provider="heuristic-fallback",
        model="crashlens-rule-v1",
        suspect_commit_sha=suspect_sha,
        suspect_file=suspect_file,
        root_cause_summary=summary,
        plain_english_explanation=explanation,
        suggested_fix=fix,
        confidence=confidence,
        latency_ms=elapsed_ms,
    )


async def analyze_incident(
    service_name: str,
    error_type: str,
    message: str,
    stack_trace: str,
    commits: list[CommitInfo],
) -> DetectiveResult:
    """Analyze incident stack trace + recent GitHub commits using configured LLM or heuristic fallback."""
    settings = get_settings()
    start = time.perf_counter()

    provider = settings.llm_provider.lower().strip()
    if provider == "mock" or (provider != "ollama" and not settings.llm_api_key):
        elapsed = max(1, int((time.perf_counter() - start) * 1000))
        return _heuristic_analysis(service_name, error_type, message, stack_trace, commits, elapsed)

    commit_context = "\n\n".join(
        f"Commit {c.sha} by {c.author}: {c.message}\nFiles: {', '.join(c.files_changed)}\n{c.patch_snippet}"
        for c in commits
    ) or "No recent GitHub commits available."

    prompt = (
        "You are a senior SRE & backend engineer diagnosing a production crash.\n"
        "Return ONLY valid JSON with keys: suspect_commit_sha (string or null), suspect_file (string or null), "
        "root_cause_summary (1 sentence), plain_english_explanation (2-3 sentences), "
        "suggested_fix (short code snippet), confidence (float 0.0-1.0).\n\n"
        f"Service: {service_name}\n"
        f"Error Type: {error_type}\n"
        f"Message: {message}\n"
        f"Stack Trace:\n{stack_trace[:2500]}\n\n"
        f"Recent Commits:\n{commit_context[:2500]}"
    )

    base_url = settings.llm_base_url.strip()
    if not base_url:
        if provider == "groq":
            base_url = "https://api.groq.com/openai/v1"
        elif provider == "gemini":
            base_url = "https://generativelanguage.googleapis.com/v1beta/openai"
        elif provider == "ollama":
            base_url = "http://localhost:11434/v1"
        else:
            base_url = "https://api.openai.com/v1"

    headers = {"Content-Type": "application/json"}
    if settings.llm_api_key:
        headers["Authorization"] = f"Bearer {settings.llm_api_key}"

    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.post(
                f"{base_url.rstrip('/')}/chat/completions",
                headers=headers,
                json={
                    "model": settings.llm_model,
                    "messages": [{"role": "user", "content": prompt}],
                    "temperature": 0.1,
                    "response_format": {"type": "json_object"},
                },
            )
            resp.raise_for_status()
            content = resp.json()["choices"][0]["message"]["content"]
            parsed = json.loads(content)
            elapsed = max(1, int((time.perf_counter() - start) * 1000))
            return DetectiveResult(
                provider=provider,
                model=settings.llm_model,
                suspect_commit_sha=parsed.get("suspect_commit_sha"),
                suspect_file=parsed.get("suspect_file") or _extract_suspect_file(stack_trace),
                root_cause_summary=parsed.get("root_cause_summary", "Root cause identified."),
                plain_english_explanation=parsed.get("plain_english_explanation", ""),
                suggested_fix=parsed.get("suggested_fix", ""),
                confidence=float(parsed.get("confidence", 0.85)),
                latency_ms=elapsed,
            )
    except Exception as exc:
        logger.warning("LLM detective call failed (%s), falling back to heuristic: %s", provider, exc)
        elapsed = max(1, int((time.perf_counter() - start) * 1000))
        return _heuristic_analysis(service_name, error_type, message, stack_trace, commits, elapsed)
