"""Lightweight in-memory sliding-window rate limiter for sensitive TRACE endpoints."""
from __future__ import annotations

import os
import threading
import time
from collections import defaultdict, deque

from fastapi import HTTPException, Request, status

_LOCK = threading.Lock()
_BUCKETS: dict[str, deque[float]] = defaultdict(deque)


def reset_rate_limits() -> None:
    """Clear all in-memory rate-limit counters (used by tests)."""
    with _LOCK:
        _BUCKETS.clear()


def _client_key(request: Request, scope: str) -> str:
    forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    host = forwarded or (request.client.host if request.client else "unknown")
    return f"{scope}:{host}"


def rate_limit(scope: str, max_requests: int, window_seconds: int = 60):
    """FastAPI dependency enforcing a per-IP sliding-window rate limit."""

    def _dependency(request: Request) -> None:
        if os.environ.get("TRACE_RATE_LIMIT_ENABLED", "1") in ("0", "false", "False"):
            return
        now = time.monotonic()
        cutoff = now - window_seconds
        key = _client_key(request, scope)
        with _LOCK:
            q = _BUCKETS[key]
            while q and q[0] <= cutoff:
                q.popleft()
            if len(q) >= max_requests:
                retry_after = max(1, int(window_seconds - (now - q[0])))
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Too many requests. Please wait a moment before trying again.",
                    headers={"Retry-After": str(retry_after)},
                )
            q.append(now)

    return _dependency
