"""TRACE FastAPI application."""
from __future__ import annotations

import os
import re
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from .config import SEED_ON_START, WEB_DIST
from .database import SessionLocal, init_db
from .routers import admin, agent, appointments, assistant, auth, billcheck, blood, context, documents, estimate, hospitals, journeys, meta, phr, plans, profile, reports, schemes, shortlist
from .seed import seed_database


@asynccontextmanager
async def lifespan(app: FastAPI):
    from ai import cost_model, triage_model
    from ai.train import ensure_trained

    ensure_trained()
    triage_model.load()
    cost_model.load()
    init_db()
    if SEED_ON_START:
        with SessionLocal() as db:
            summary = seed_database(db)
            if summary["facilities_created"] or summary["prices_created"]:
                print("TRACE seed:", summary)
    yield


app = FastAPI(
    title="TRACE API",
    version="1.0.0",
    description=(
        "TRACE (Treatment Rate And Cost Estimator). Know the cost before you go. "
        "All prices and reports are synthetic sample data anchored to public Indian rate schemes. "
        "Estimates are indicative and are not hospital quotes or medical advice."
    ),
    lifespan=lifespan,
    docs_url="/docs",
    redoc_url="/redoc",
    openapi_url="/openapi.json",
)

_origins = [o.strip() for o in os.environ.get("TRACE_CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3003,http://127.0.0.1:3003").split(",") if o.strip()]
MAX_REQUEST_BODY_BYTES = int(os.environ.get("TRACE_MAX_BODY_BYTES", str(12 * 1024 * 1024)))

app.add_middleware(
    CORSMiddleware,
    allow_origins=_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Accept", "Authorization"],
)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    # Reject oversized payloads before body buffering
    content_length = request.headers.get("content-length")
    if content_length:
        try:
            if int(content_length) > MAX_REQUEST_BODY_BYTES:
                return JSONResponse(status_code=413, content={"detail": "Request payload is too large."})
        except ValueError:
            return JSONResponse(status_code=400, content={"detail": "Invalid Content-Length header."})

    # Origin check on state-changing requests when an Origin header is sent
    if request.method in ("POST", "PUT", "PATCH", "DELETE"):
        origin = request.headers.get("origin")
        if origin:
            proto = request.headers.get("x-forwarded-proto", request.url.scheme).split(",")[0].strip()
            host = request.headers.get("x-forwarded-host", request.headers.get("host", "")).split(",")[0].strip()
            host_origin = f"{proto}://{host}"
            is_local_loopback = bool(
                re.match(r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$", origin)
                and (host.startswith("localhost") or host.startswith("127.0.0.1") or host == "testserver")
            )
            if origin not in _origins and origin != host_origin and not is_local_loopback:
                return JSONResponse(status_code=403, content={"detail": "Cross-origin request rejected."})

    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(self), payment=()")
    return response


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    return JSONResponse(status_code=500, content={"detail": "Something went wrong on the server. Please try again."})


for router in (meta.router, auth.router, assistant.router, agent.router, documents.router, estimate.router, hospitals.router, billcheck.router, reports.router, plans.router, journeys.router, schemes.router, profile.router, phr.router, appointments.router, blood.router, context.router, shortlist.router, admin.router):
    app.include_router(router)


# ---------------------------------------------------------------------------
# Serve the built React app (single service deploy on Render)
# ---------------------------------------------------------------------------
if WEB_DIST.exists():
    assets_dir = WEB_DIST / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    async def spa(full_path: str):
        if full_path.startswith("api/") or full_path in ("api", "docs", "redoc", "openapi.json"):
            return JSONResponse(status_code=404, content={"detail": "Not found."})
        candidate = (WEB_DIST / full_path).resolve()
        try:
            candidate.relative_to(WEB_DIST.resolve())
        except ValueError:
            candidate = WEB_DIST / "index.html"
        if full_path and candidate.is_file():
            headers = {"Cache-Control": "no-cache"} if candidate.name in ("sw.js", "manifest.webmanifest", "index.html") else None
            return FileResponse(candidate, headers=headers)
        return FileResponse(WEB_DIST / "index.html", headers={"Cache-Control": "no-cache"})
