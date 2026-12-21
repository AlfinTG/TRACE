"""Role and migration tests."""
from __future__ import annotations

from conftest import DEMO_ADMIN, DEMO_PATIENT


def _me(client):
    return client.get("/api/auth/me").json()["user"]


def test_demo_accounts_have_expected_roles(client):
    assert client.post("/api/auth/login", json=DEMO_ADMIN).status_code == 200
    assert _me(client)["role"] == "admin"
    client.post("/api/auth/logout")
    assert client.post("/api/auth/login", json=DEMO_PATIENT).status_code == 200
    assert _me(client)["role"] == "patient"


def test_new_signup_is_patient(client, signup):
    signup()
    assert _me(client)["role"] == "patient"


def test_staff_demo_account_exists(client):
    r = client.post("/api/auth/login", json={"email": "staff@trace.demo", "password": "TraceStaff#2026"})
    assert r.status_code == 200
    assert _me(client)["role"] == "staff"


def test_non_admin_403_on_admin_and_staff_not_admin(client):
    client.post("/api/auth/login", json={"email": "staff@trace.demo", "password": "TraceStaff#2026"})
    assert client.get("/api/admin/stats").status_code == 403
    assert client.get("/api/admin/users").status_code == 403
