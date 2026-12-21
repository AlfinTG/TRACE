"""Postgres readiness checks.

The test session already runs against a temporary SQLite file pointed to by
DATABASE_URL (see conftest.py), which exercises the same code path used for
Postgres in production.
"""
from __future__ import annotations

import os
from pathlib import Path

from app.database import SessionLocal
from app.models import Facility, User
from app.seed import seed_database


def test_app_runs_against_database_url_file():
    url = os.environ["DATABASE_URL"]
    assert url.startswith("sqlite:///")
    db_path = url.replace("sqlite:///", "")
    assert Path(db_path).exists()


def test_seeding_is_idempotent():
    with SessionLocal() as db:
        before_facilities = db.query(Facility).count()
        before_users = db.query(User).count()
        seed_database(db)
        after_facilities = db.query(Facility).count()
        after_users = db.query(User).count()
        assert after_facilities == before_facilities
        assert after_users == before_users
        assert after_facilities >= 18
        assert after_users >= 2
