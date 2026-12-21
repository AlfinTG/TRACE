"""TRACE FastAPI application."""
from __future__ import annotations

import os
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from .config import SEED_ON_START, WEB_DIST
from .database import SessionLocal, init_db
from .routers import admin, assistant, auth, billcheck, estimate, hospitals, meta, plans, profile, reports, shared, shortlist
from .seed import seed_database


@asynccontextmanager
async def lifespan(app: FastAPI):
    from ai.train import ensure_trained

    ensure_trained()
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

_origins = [o.strip() for o in os.environ.get("TRACE_CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()")
    csp = (
        "default-src 'self'; "
        "script-src 'self'; "
        "style-src 'self' 'unsafe-inline'; "
        "img-src 'self' data: https://*.tile.openstreetmap.org; "
        "font-src 'self' data:; "
        "connect-src 'self'; "
        "frame-ancestors 'none'"
    )
    response.headers.setdefault("Content-Security-Policy", csp)
    return response


from fastapi import HTTPException as _HTTPException
from starlette.exceptions import HTTPException as _StarletteHTTPException


@app.exception_handler(_StarletteHTTPException)
async def http_exception_handler(request: Request, exc: _StarletteHTTPException):
    detail = exc.detail if isinstance(exc.detail, str) else "Request failed."
    if exc.status_code == 404:
        detail = detail or "Not found."
    return JSONResponse(status_code=exc.status_code, content={"detail": detail})


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    return JSONResponse(status_code=500, content={"detail": "Something went wrong on the server. Please try again."})


for router in (meta.router, auth.router, assistant.router, estimate.router, hospitals.router, billcheck.router, reports.router, plans.router, profile.router, admin.router, shared.router, shortlist.router):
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
