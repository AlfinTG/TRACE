"""Depth tests for the flows a health department would check."""
from __future__ import annotations

import csv
import io

import pytest

import ai
from conftest import DEMO_ADMIN, DEMO_PATIENT


def test_signup_and_signin(client):
    email = "depth_signup@test.demo"
    r = client.post("/api/auth/register", json={"name": "Depth User", "email": email, "password": "TraceDepth#2026"})
    assert r.status_code == 201
    assert r.json()["user"]["email"] == email
    assert client.get("/api/auth/me").status_code == 200

    client.post("/api/auth/logout")
    r2 = client.post("/api/auth/login", json={"email": email, "password": "TraceDepth#2026"})
    assert r2.status_code == 200
    assert r2.json()["user"]["email"] == email


def test_wrong_password_lockout(client):
    statuses = []
    for _ in range(11):
        r = client.post("/api/auth/login", json={"email": "patient@trace.demo", "password": "WrongPassword#1"})
        statuses.append(r.status_code)
    assert 429 in statuses
    assert statuses[-1] == 429


def test_estimate_range_order_all_treatments_and_cities(client):
    for treatment_id in ai.TREATMENT_IDS:
        for city in ("indore", "bhopal"):
            r = client.post(
                "/api/estimate",
                json={"treatment_id": treatment_id, "city": city, "hospital_type": "private", "room_class": "semi_private"},
            )
            assert r.status_code == 200, (treatment_id, city, r.text)
            body = r.json()
            assert 0 < body["low"] < body["mid"] < body["high"], (treatment_id, city, body)


def test_bill_check_flags_overpriced_and_passes_fair(client):
    over = client.post(
        "/api/bill-check",
        json={"treatment_id": "knee_replacement", "city": "indore", "hospital_type": "private", "quoted_total": 420000},
    )
    assert over.status_code == 200
    body = over.json()
    assert body["verdict"] == "very_high"
    assert body["flags"]

    mid = client.post(
        "/api/estimate",
        json={"treatment_id": "cataract_surgery", "city": "indore", "hospital_type": "trust", "room_class": "semi_private"},
    ).json()["mid"]
    fair = client.post(
        "/api/bill-check",
        json={"treatment_id": "cataract_surgery", "city": "indore", "hospital_type": "trust", "quoted_total": mid},
    )
    assert fair.status_code == 200
    assert fair.json()["verdict"] == "fair"


def test_care_plan_create_edit_delete(client):
    assert client.post("/api/auth/login", json=DEMO_PATIENT).status_code == 200
    created = client.post(
        "/api/plans",
        json={"title": "Depth test plan", "treatment_id": "knee_replacement", "city": "indore"},
    )
    assert created.status_code == 201
    plan_id = created.json()["id"]
    assert created.json()["title"] == "Depth test plan"

    edited = client.patch(f"/api/plans/{plan_id}", json={"budget": 123456})
    assert edited.status_code == 200
    assert edited.json()["budget"] == 123456

    deleted = client.delete(f"/api/plans/{plan_id}")
    assert deleted.status_code == 200
    assert client.get(f"/api/plans/{plan_id}").status_code == 404


def test_reminder_ics_download(client):
    assert client.post("/api/auth/login", json=DEMO_PATIENT).status_code == 200
    created = client.post(
        "/api/plans",
        json={"title": "ICS test plan", "treatment_id": "knee_replacement", "city": "indore"},
    )
    assert created.status_code == 201
    plan_id = created.json()["id"]
    r = client.get(f"/api/plans/{plan_id}/calendar.ics")
    assert r.status_code == 200
    assert "text/calendar" in r.headers["content-type"]
    assert "BEGIN:VCALENDAR" in r.text
    client.delete(f"/api/plans/{plan_id}")


def test_admin_csv_export_row_counts(client):
    assert client.post("/api/auth/login", json=DEMO_ADMIN).status_code == 200
    fac_csv = client.get("/api/admin/facilities.csv")
    assert fac_csv.status_code == 200
    fac_rows = list(csv.reader(io.StringIO(fac_csv.text)))
    # header + at least 18 facilities
    assert len(fac_rows) >= 19
    assert fac_rows[0][0] == "id"

    price_csv = client.get("/api/admin/prices.csv")
    assert price_csv.status_code == 200
    price_rows = list(csv.reader(io.StringIO(price_csv.text)))
    assert len(price_rows) >= 271
    assert price_rows[0][1] == "facility_id"


def test_audit_log_entry_for_admin_write(client):
    assert client.post("/api/auth/login", json=DEMO_ADMIN).status_code == 200
    before = client.get("/api/admin/audit").json()["count"]
    payload = {
        "name": "Audit Test Clinic",
        "kind": "clinic",
        "city": "Indore",
        "area": "Vijay Nagar",
        "address": "Sample address",
        "lat": 22.75,
        "lon": 75.89,
        "type": "trust",
        "price_band": "budget",
        "price_index": 0.8,
        "emergency": False,
        "specialties": ["general_medicine"],
        "services": ["lab"],
        "description": "Audit test.",
    }
    created = client.post("/api/admin/facilities", json=payload)
    assert created.status_code == 201
    fac_id = created.json()["facility"]["id"]
    after = client.get("/api/admin/audit").json()["count"]
    assert after > before
    client.delete(f"/api/admin/facilities/{fac_id}")
