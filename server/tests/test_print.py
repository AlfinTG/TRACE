"""Tests for the print-ready estimate sheet endpoint."""
from __future__ import annotations

from fastapi.testclient import TestClient

from app.main import app


def test_print_unknown_returns_404(client):
    r = client.post("/api/auth/login", json={"email": "patient@trace.demo", "password": "TracePatient#2026"})
    assert r.status_code == 200
    assert client.get("/api/plans/999999/print").status_code == 404


def test_print_non_owner_returns_403(client):
    client.post("/api/auth/login", json={"email": "patient@trace.demo", "password": "TracePatient#2026"})
    created = client.post("/api/plans", json={"title": "Print plan", "treatment_id": "blood_count", "city": "indore"})
    assert created.status_code == 201
    plan_id = created.json()["id"]

    other = TestClient(app)
    try:
        other.post("/api/auth/register", json={"name": "Other", "email": "print_other@test.demo", "password": "TraceOther#2026"})
        other.post("/api/auth/login", json={"email": "print_other@test.demo", "password": "TraceOther#2026"})
        assert other.get(f"/api/plans/{plan_id}/print").status_code == 403
    finally:
        other.close()


def test_print_owner_ok(client):
    client.post("/api/auth/login", json={"email": "patient@trace.demo", "password": "TracePatient#2026"})
    created = client.post("/api/plans", json={"title": "Print plan 2", "treatment_id": "blood_count", "city": "indore"})
    plan_id = created.json()["id"]
    r = client.get(f"/api/plans/{plan_id}/print")
    assert r.status_code == 200
    assert r.json()["id"] == plan_id
    assert "disclaimer" in r.json()
