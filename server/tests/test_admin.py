"""API tests for the admin dashboard and its access control."""
from __future__ import annotations

from conftest import DEMO_ADMIN


def test_demo_patient_can_use_seeded_plan(client):
    r = client.post("/api/auth/login", json={"email": "patient@trace.demo", "password": "TracePatient#2026"})
    assert r.status_code == 200
    plans = client.get("/api/plans").json()["plans"]
    assert len(plans) >= 1
    demo = next(p for p in plans if p["title"] == "Knee replacement for my father")
    assert demo["budget"] > 100000
    assert demo["facility_name"]
    assert len(demo["items"]) >= 4
    assert demo["totals"]["planned"] > 0


def test_admin_routes_reject_anonymous_and_patients(client, signup):
    assert client.get("/api/admin/stats").status_code == 401
    assert client.get("/api/admin/facilities").status_code == 401

    signup("Not An Admin")
    for method, path in [
        ("get", "/api/admin/stats"),
        ("get", "/api/admin/facilities"),
        ("post", "/api/admin/facilities"),
        ("put", "/api/admin/facilities/1"),
        ("delete", "/api/admin/facilities/1"),
    ]:
        response = getattr(client, method)(path, json={"name": "Hack", "area": "X", "address": "Y", "lat": 22.7, "lon": 75.8}) if method in ("post", "put") else getattr(client, method)(path)
        assert response.status_code == 403, f"{method} {path}"
    # The patient still cannot reach the admin UI data.
    assert client.get("/api/admin/stats").status_code == 403


def test_admin_stats_shape(client):
    assert client.post("/api/auth/login", json=DEMO_ADMIN).status_code == 200
    stats = client.get("/api/admin/stats")
    assert stats.status_code == 200
    body = stats.json()
    assert body["counts"]["facilities"] >= 18
    assert body["counts"]["price_entries"] >= 270
    assert body["counts"]["users"] >= 2
    assert body["models"]["triage"]["test_accuracy"] > 0.6
    assert body["models"]["cost"]["r2"] > 0.85
    assert body["data_sources"]
    assert "synthetic" in body["synthetic_disclosure"].lower()
    assert len(body["choices"]["treatments"]) == 15
    assert len(body["choices"]["specialties"]) == 12
    for key in ("demand_by_specialty", "demand_by_city", "estimates_by_treatment", "bill_check_verdicts", "recent_queries", "facilities_by_city"):
        assert key in body


def test_admin_facility_and_price_crud(client):
    assert client.post("/api/auth/login", json=DEMO_ADMIN).status_code == 200
    before = client.get("/api/hospitals").json()["count"]

    payload = {
        "name": "Sample Test Clinic",
        "kind": "clinic",
        "city": "Indore",
        "area": "Vijay Nagar",
        "address": "Sample address, Vijay Nagar, Indore",
        "lat": 22.7533,
        "lon": 75.8937,
        "type": "trust",
        "price_band": "budget",
        "price_index": 0.8,
        "emergency": False,
        "specialties": ["general_medicine", "orthopedics"],
        "services": ["lab", "pharmacy"],
        "description": "Synthetic listing created in a test.",
    }
    created = client.post("/api/admin/facilities", json=payload)
    assert created.status_code == 201, created.text
    fac = created.json()["facility"]
    fac_id = fac["id"]
    assert fac["name"] == "Sample Test Clinic"
    assert fac["prices"] == []
    assert client.get("/api/hospitals").json()["count"] == before + 1

    # Invalid choices are rejected.
    bad_city = client.post("/api/admin/facilities", json={**payload, "city": "Mumbai"})
    assert bad_city.status_code == 422
    bad_specialty = client.post("/api/admin/facilities", json={**payload, "specialties": ["astrology"]})
    assert bad_specialty.status_code == 422

    # Disappears from the public search when the city filter is Bhopal, appears for Indore specialty.
    assert all(i["id"] != fac_id for i in client.get("/api/hospitals", params={"city": "Bhopal"}).json()["items"])
    ortho = client.get("/api/hospitals", params={"city": "Indore", "specialty": "orthopedics"}).json()["items"]
    assert any(i["id"] == fac_id for i in ortho)

    # Update.
    updated = client.put(f"/api/admin/facilities/{fac_id}", json={"name": "Sample Test Clinic Renamed", "emergency": True, "price_index": 0.9})
    assert updated.status_code == 200
    fac = updated.json()["facility"]
    assert fac["name"] == "Sample Test Clinic Renamed"
    assert fac["emergency"] is True
    assert fac["price_index"] == 0.9

    # Upsert a price entry.
    priced = client.post(f"/api/admin/facilities/{fac_id}/prices", json={"treatment_id": "general_consultation", "price": 450, "basis": "Sample admin price"})
    assert priced.status_code == 201
    prices = priced.json()["facility"]["prices"]
    assert len(prices) == 1 and prices[0]["price"] == 450 and prices[0]["treatment_id"] == "general_consultation"
    price_id = prices[0]["id"]

    # Public detail shows the price.
    public = client.get(f"/api/hospitals/{fac_id}").json()["facility"]
    assert len(public["prices"]) == 1 and public["prices"][0]["price"] == 450

    # Second upsert for the same treatment replaces the price instead of duplicating.
    again = client.post(f"/api/admin/facilities/{fac_id}/prices", json={"treatment_id": "general_consultation", "price": 500, "basis": "Sample admin price updated"})
    prices = again.json()["facility"]["prices"]
    assert len(prices) == 1 and prices[0]["price"] == 500

    bad_price = client.post(f"/api/admin/facilities/{fac_id}/prices", json={"treatment_id": "not_real", "price": 100})
    assert bad_price.status_code == 422

    deleted_price = client.delete(f"/api/admin/prices/{price_id}")
    assert deleted_price.status_code == 200
    assert deleted_price.json()["facility"]["prices"] == []

    # Delete facility.
    gone = client.delete(f"/api/admin/facilities/{fac_id}")
    assert gone.status_code == 200
    assert client.get(f"/api/hospitals/{fac_id}").status_code == 404
    assert client.get("/api/hospitals").json()["count"] == before
    assert client.delete(f"/api/admin/facilities/{fac_id}").status_code == 404


def test_activity_is_counted_for_admin(client):
    assert client.post("/api/auth/login", json=DEMO_ADMIN).status_code == 200
    before = client.get("/api/admin/stats").json()["counts"]

    anon = client.__class__(client.app)
    try:
        assert anon.post("/api/assistant/chat", json={"message": "knee pain", "lang": "en", "city": "Indore"}).status_code == 200
        assert anon.post("/api/estimate", json={"treatment_id": "knee_replacement", "city": "indore", "hospital_type": "private", "room_class": "semi_private"}).status_code == 200
        assert anon.post("/api/bill-check", json={"treatment_id": "knee_replacement", "city": "indore", "hospital_type": "private", "quoted_total": 420000}).status_code == 200
    finally:
        anon.close()

    after = client.get("/api/admin/stats").json()
    assert after["counts"]["triage_queries"] == before["triage_queries"] + 1
    assert after["counts"]["estimates"] == before["estimates"] + 1
    assert after["counts"]["bill_checks"] == before["bill_checks"] + 1
    assert after["recent_queries"][0]["query"] == "knee pain"
    assert after["recent_queries"][0]["top_specialty"] == "orthopedics"
    assert any(row["verdict"] == "very_high" for row in after["bill_check_verdicts"])
    assert any(row["treatment_id"] == "knee_replacement" for row in after["estimates_by_treatment"])
