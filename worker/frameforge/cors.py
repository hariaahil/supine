"""CORS origin defaults for the FrameForge local worker."""
from __future__ import annotations

DEFAULT_ALLOWED_ORIGINS = (
    "https://frameforge-studio-liard.vercel.app",
    "https://frameforge-studio-6925ybude-hariaahil-2008s-projects.vercel.app",
    "https://frameforge-studio.thari6262.workers.dev",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
)


def resolve_allowed_origins(configured: str | None = None) -> list[str]:
    """Merge operator-provided origins with mandatory FrameForge dashboard origins."""
    candidates = list(DEFAULT_ALLOWED_ORIGINS)
    if configured:
        candidates.extend(configured.split(","))

    result: list[str] = []
    seen: set[str] = set()
    for candidate in candidates:
        origin = candidate.strip().rstrip("/")
        if origin and origin not in seen:
            seen.add(origin)
            result.append(origin)
    return result
