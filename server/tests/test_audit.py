"""Audit trail tests for admin edits."""
from __future__ import annotations

from conftest import DEMO_ADMIN


def test_audit_row_recorded_on_facility_update(client):
    assert client.post("/api/auth/login", json=DEMO_ADMIN).status_code == 200
    # create a facility
    payload = {
        "name": "Audit Clinic",
        "kind": "clinic",
        "city": "Indore",
        "area": "Vijay Nagar",
        "address": "Audit address",
        "lat": 22.75,
        "lon": 75.9,
        "type": "trust",
        "price_band": "budget",
        "price_index": 0.9,
        "emergency": False,
        "specialties": ["general_medicine"],
        "services": ["lab"],
        "description": "audit",
    }
    fac = client.post("/api/admin/facilities", json=payload).json()["facility"]
    fid = fac["id"]

    # update name
    client.put(f"/api/admin/facilities/{fid}", json={"name": "Audit Clinic Renamed"})
    audit = client.get("/api/admin/audit").json()
    assert audit["count"] >= 1
    row = next(r for r in audit["items"] if r["field"] == "name" and r["table"] == "facilities")
    assert row["old_value"] == "Audit Clinic"
    assert row["new_value"] == "Audit Clinic Renamed"
    assert row["actor_email"] == DEMO_ADMIN["email"]

    # cleanup
    client.delete(f"/api/admin/facilities/{fid}")


def test_audit_row_recorded_on_price_update(client):
    assert client.post("/api/auth/login", json=DEMO_ADMIN).status_code == 200
    payload = {
        "name": "Audit Price Clinic",
        "kind": "clinic",
        "city": "Indore",
        "area": "Vijay Nagar",
        "address": "Audit address",
        "lat": 22.75,
        "lon": 75.9,
        "type": "trust",
        "price_band": "budget",
        "price_index": 0.9,
        "emergency": False,
        "specialties": ["general_medicine"],
        "services": ["lab"],
        "description": "audit",
    }
    fac = client.post("/api/admin/facilities", json=payload).json()["facility"]
    fid = fac["id"]
    priced = client.post(f"/api/admin/facilities/{fid}/prices", json={"treatment_id": "general_consultation", "price": 450, "basis": "b"}).json()["facility"]
    price_id = priced["prices"][0]["id"]
    client.put(f"/api/admin/prices/{price_id}", json={"price": 600})
    audit = client.get("/api/admin/audit").json()
    row = next(r for r in audit["items"] if r["field"] == "price" and r["table"] == "price_entries")
    assert row["old_value"] == "450"
    assert row["new_value"] == "600"
    client.delete(f"/api/admin/facilities/{fid}")


def test_audit_requires_admin(client, signup):
    assert client.get("/api/admin/audit").status_code == 401
    signup()
    assert client.get("/api/admin/audit").status_code == 403


def test_audit_list_visible_to_admin(client):
    assert client.post("/api/auth/login", json=DEMO_ADMIN).status_code == 200
    audit = client.get("/api/admin/audit").json()
    assert "items" in audit and "count" in audit
    assert isinstance(audit["items"], list)


def test_role_change_writes_audit_row(client):
    from conftest import DEMO_ADMIN
    assert client.post("/api/auth/login", json=DEMO_ADMIN).status_code == 200
    users = client.get("/api/admin/users").json()["items"]
    target = next(u for u in users if u["email"] != DEMO_ADMIN["email"])
    before = client.get("/api/admin/audit").json()["count"]
    r = client.put(f"/api/admin/users/{target['id']}", json={"role": "staff"})
    assert r.status_code == 200, r.text
    assert r.json()["user"]["role"] == "staff"
    after = client.get("/api/admin/audit").json()
    assert after["count"] > before
    row = next(x for x in after["items"] if x["field"] == "role" and x["table"] == "users")
    assert row["old_value"] != "staff"
    assert row["new_value"] == "staff"
    # restore
    client.put(f"/api/admin/users/{target['id']}", json={"role": target["role"]})
