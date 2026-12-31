import logging
from dataclasses import dataclass

import httpx

from app.core.config import get_settings

logger = logging.getLogger(__name__)


@dataclass
class CommitInfo:
    sha: str
    message: str
    author: str
    files_changed: list[str]
    patch_snippet: str


async def fetch_recent_commits(repo: str | None, limit: int = 3) -> list[CommitInfo]:
    """Fetch recent commits and file patches from GitHub REST API if repo is configured."""
    settings = get_settings()
    target_repo = (repo or settings.default_github_repo or "").strip()
    if not target_repo or "/" not in target_repo:
        return []

    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "CrashLens-Detective/1.0",
    }
    if settings.github_token:
        headers["Authorization"] = f"Bearer {settings.github_token}"

    commits: list[CommitInfo] = []
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.get(
                f"https://api.github.com/repos/{target_repo}/commits",
                params={"per_page": limit},
                headers=headers,
            )
            if resp.status_code != 200:
                logger.warning("GitHub commits API returned %s for %s", resp.status_code, target_repo)
                return []

            for item in resp.json()[:limit]:
                sha = item.get("sha", "")[:12]
                commit_data = item.get("commit", {})
                message = commit_data.get("message", "").splitlines()[0]
                author = commit_data.get("author", {}).get("name", "unknown")

                detail_resp = await client.get(
                    f"https://api.github.com/repos/{target_repo}/commits/{item['sha']}",
                    headers=headers,
                )
                files_changed: list[str] = []
                patch_parts: list[str] = []
                if detail_resp.status_code == 200:
                    for f in detail_resp.json().get("files", [])[:4]:
                        fname = f.get("filename", "")
                        files_changed.append(fname)
                        patch = f.get("patch", "")
                        if patch:
                            patch_parts.append(f"--- {fname} ---\n{patch[:500]}")

                commits.append(
                    CommitInfo(
                        sha=sha,
                        message=message,
                        author=author,
                        files_changed=files_changed,
                        patch_snippet="\n".join(patch_parts)[:1200],
                    )
                )
    except Exception as exc:
        logger.warning("Failed to fetch GitHub commits for %s: %s", target_repo, exc)

    return commits
