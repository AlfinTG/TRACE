"""Pytest setup: one temporary SQLite database for the whole test session."""
from __future__ import annotations

import os
import sys
import tempfile
import uuid
from pathlib import Path

import pytest

SERVER_DIR = Path(__file__).resolve().parents[1]
if str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))

TEST_DB = Path(tempfile.gettempdir()) / f"trace_pytest_{os.getpid()}.db"
if TEST_DB.exists():
    TEST_DB.unlink()

os.environ["DATABASE_URL"] = f"sqlite:///{TEST_DB}"
os.environ["TRACE_SEED_ON_START"] = "1"
os.environ.pop("TRACE_WEB_DIST", None)

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402
from app.ratelimit import _buckets as _rate_buckets  # noqa: E402

DEMO_PATIENT = {"email": "patient@trace.demo", "password": "TracePatient#2026"}
DEMO_ADMIN = {"email": "admin@trace.demo", "password": "TraceAdmin#2026"}


@pytest.fixture(scope="session")
def app_client():
    """Session client: entering the context runs the real startup (train check, create tables, seed)."""
    with TestClient(app) as client:
        yield client


@pytest.fixture()
def client(app_client):
    """Function client with its own cookie jar, sharing the already-started app and database."""
    _rate_buckets.clear()
    c = TestClient(app)
    yield c
    c.close()


@pytest.fixture()
def signup(client):
    def _signup(name: str = "Test Patient") -> dict:
        email = f"tester_{uuid.uuid4().hex[:12]}@test.demo"
        r = client.post("/api/auth/register", json={"name": name, "email": email, "password": "TraceTest#2026"})
        assert r.status_code == 201, r.text
        return r.json()["user"]

    return _signup
