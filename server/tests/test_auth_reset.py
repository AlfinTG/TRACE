"""Tests for the password reset flow."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from app.database import SessionLocal
from app.models import PasswordResetToken

DEMO_ADMIN = {"email": "admin@trace.demo", "password": "TraceAdmin#2026"}


def _login(client, creds):
    r = client.post("/api/auth/login", json=creds)
    assert r.status_code == 200, r.text
    return r


def test_forgot_password_neutral_for_unknown_and_known(client):
    unknown = client.post("/api/auth/forgot-password", json={"email": "nobody@example.com"})
    assert unknown.status_code == 200
    assert "reset_token" not in unknown.json()
    assert unknown.json()["message"] == "If that email exists, a reset link has been sent."

    known = client.post("/api/auth/forgot-password", json={"email": "patient@trace.demo"})
    assert known.status_code == 200
    assert "reset_token" not in known.json()
    assert known.json()["message"] == "If that email exists, a reset link has been sent."


def test_forgot_password_rate_limit(client):
    # Repeated calls should eventually be rate limited.
    statuses = []
    for _ in range(8):
        r = client.post("/api/auth/forgot-password", json={"email": "patient@trace.demo"})
        statuses.append(r.status_code)
    assert 429 in statuses


def test_reset_token_expiry_rejected(client):
    _login(client, DEMO_ADMIN)
    r = client.post("/api/admin/password-resets/issue", json={"email": "patient@trace.demo"})
    assert r.status_code == 201, r.text
    token = r.json()["reset_token"]

    # Expire the token directly in the database.
    db = SessionLocal()
    try:
        row = db.query(PasswordResetToken).order_by(PasswordResetToken.id.desc()).first()
        row.expires_at = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(minutes=5)
        db.commit()
    finally:
        db.close()

    rr = client.post("/api/auth/reset-password", json={"token": token, "new_password": "TracePatient#2027"})
    assert rr.status_code == 400
    assert "expired" in rr.json()["detail"].lower()


def test_reset_token_works_when_valid(client):
    _login(client, DEMO_ADMIN)
    r = client.post("/api/admin/password-resets/issue", json={"email": "patient@trace.demo"})
    assert r.status_code == 201, r.text
    token = r.json()["reset_token"]
    rr = client.post("/api/auth/reset-password", json={"token": token, "new_password": "TracePatient#2026"})
    assert rr.status_code == 200, rr.text
    # Restore demo password for later tests.
    _login(client, {"email": "admin@trace.demo", "password": "TraceAdmin#2026"})
    r2 = client.post("/api/admin/password-resets/issue", json={"email": "patient@trace.demo"})
    t2 = r2.json()["reset_token"]
    client.post("/api/auth/reset-password", json={"token": t2, "new_password": "TracePatient#2026"})
