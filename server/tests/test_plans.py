"""API tests for care plans, budgets, expenses, calendar and the consent-first health profile."""
from __future__ import annotations

from fastapi.testclient import TestClient

from app.main import app


# ---------------------------------------------------------------------------
# Care plans
# ---------------------------------------------------------------------------

def test_plan_requires_sign_in(client):
    assert client.get("/api/plans").status_code == 401
    assert client.post("/api/plans", json={"title": "Test plan", "treatment_id": "blood_count", "city": "indore"}).status_code == 401
    assert client.get("/api/plans/1/calendar.ics").status_code == 401


def test_plan_budget_and_expense_math(client, signup):
    signup()
    created = client.post(
        "/api/plans",
        json={"title": "Cataract surgery for my mother", "patient_relation": "Mother", "treatment_id": "cataract_surgery", "city": "indore", "budget": 60000, "notes": "Ask about lens brand."},
    )
    assert created.status_code == 201, created.text
    plan = created.json()
    plan_id = plan["id"]
    assert plan["budget"] == 60000
    assert plan["facility_name"] == ""
    assert len(plan["items"]) >= 3
    assert plan["totals"]["budget"] == 60000
    assert plan["totals"]["planned"] == sum(i["planned_amount"] for i in plan["items"])
    assert plan["totals"]["spent"] == 0
    assert plan["totals"]["remaining"] == 60000
    assert plan["reminders"] and all(r["days_away"] >= 0 for r in plan["reminders"])

    # Log real expenses.
    r = client.post(f"/api/plans/{plan_id}/expenses", json={"title": "First consultation", "category": "consultation", "amount": 15000})
    assert r.status_code == 201
    plan = r.json()
    assert plan["totals"]["spent"] == 15000
    assert plan["totals"]["remaining"] == 45000
    assert plan["totals"]["spent_percent"] == 25.0

    r = client.post(f"/api/plans/{plan_id}/expenses", json={"title": "Eye tests", "category": "test", "amount": 10000})
    plan = r.json()
    assert plan["totals"]["spent"] == 25000
    assert plan["totals"]["remaining"] == 35000

    # Reduce the budget below what is already spent: remaining goes negative, percent above 100.
    r = client.patch(f"/api/plans/{plan_id}", json={"budget": 20000})
    plan = r.json()
    assert plan["totals"]["budget"] == 20000
    assert plan["totals"]["remaining"] == -5000
    assert plan["totals"]["spent_percent"] == 125.0

    # Add, complete and remove a planned item.
    r = client.post(f"/api/plans/{plan_id}/items", json={"kind": "follow_up", "title": "Eye check after one week", "planned_amount": 800, "due_date": "2027-01-05"})
    plan = r.json()
    item = next(i for i in plan["items"] if i["title"] == "Eye check after one week")
    assert plan["totals"]["planned"] == sum(i["planned_amount"] for i in plan["items"])
    r = client.patch(f"/api/plans/{plan_id}/items/{item['id']}", json={"done": True})
    plan = r.json()
    assert next(i for i in plan["items"] if i["id"] == item["id"])["done"] is True
    assert plan["totals"]["items_done"] >= 1
    r = client.delete(f"/api/plans/{plan_id}/items/{item['id']}")
    assert r.status_code == 200
    assert all(i["id"] != item["id"] for i in r.json()["items"])

    # Remove an expense and check totals update.
    expense_id = plan["expenses"][0]["id"]
    r = client.delete(f"/api/plans/{plan_id}/expenses/{expense_id}")
    assert r.status_code == 200
    assert all(e["id"] != expense_id for e in r.json()["expenses"])
    assert r.json()["totals"]["spent"] == sum(e["amount"] for e in r.json()["expenses"])

    # Calendar download.
    ics = client.get(f"/api/plans/{plan_id}/calendar.ics")
    assert ics.status_code == 200
    assert ics.headers["content-type"].startswith("text/calendar")
    assert "attachment" in ics.headers["content-disposition"]
    assert "BEGIN:VCALENDAR" in ics.text and "END:VCALENDAR" in ics.text
    assert "BEGIN:VEVENT" in ics.text and "SUMMARY:" in ics.text

    # List includes this plan.
    listing = client.get("/api/plans").json()
    assert any(p["id"] == plan_id for p in listing["plans"])

    # Delete plan.
    assert client.delete(f"/api/plans/{plan_id}").status_code == 200
    assert client.get(f"/api/plans/{plan_id}").status_code == 404


def test_plan_default_budget_and_facility_selection(client, signup):
    signup()
    items = client.get("/api/hospitals", params={"city": "Indore"}).json()["items"]
    fac = items[0]
    r = client.post("/api/plans", json={"title": "Knee plan", "treatment_id": "knee_replacement", "city": "bhopal", "facility_id": fac["id"]})
    assert r.status_code == 201
    plan = r.json()
    assert plan["city"] == "Indore"  # facility city wins
    assert plan["facility_name"] == fac["name"]
    assert plan["budget"] > 0
    assert plan["target_date"]

    # Validation.
    bad = client.post("/api/plans", json={"title": "Bad treatment", "treatment_id": "magic_cure", "city": "indore"})
    assert bad.status_code == 422
    missing = client.post("/api/plans", json={"title": "Missing hospital", "treatment_id": "blood_count", "facility_id": 999999})
    assert missing.status_code == 404


def test_plans_are_private_to_their_owner(client, signup):
    signup()
    plan = client.post("/api/plans", json={"title": "Private plan", "treatment_id": "blood_count", "city": "indore", "budget": 5000}).json()
    plan_id = plan["id"]

    other = TestClient(app)
    try:
        other.post("/api/auth/register", json={"name": "Other Person", "email": "other_owner@test.demo", "password": "TraceOther#2026"})
        assert other.get(f"/api/plans/{plan_id}").status_code == 404
        assert other.patch(f"/api/plans/{plan_id}", json={"budget": 1}).status_code == 404
        assert other.delete(f"/api/plans/{plan_id}").status_code == 404
        assert other.post(f"/api/plans/{plan_id}/expenses", json={"title": "Sneaky", "amount": 10}).status_code == 404
        assert all(p["id"] != plan_id for p in other.get("/api/plans").json()["plans"])
    finally:
        other.close()


# ---------------------------------------------------------------------------
# Health profile with consent
# ---------------------------------------------------------------------------

def test_profile_consent_switch_and_delete(client, signup):
    assert client.get("/api/profile").status_code == 401
    signup()

    initial = client.get("/api/profile").json()
    assert initial["exists"] is False
    assert initial["consent"] is False

    saved = client.put(
        "/api/profile",
        json={
            "consent": True,
            "full_name": "Demo Patient",
            "age": 46,
            "sex": "male",
            "blood_group": "B+",
            "allergies": "Penicillin",
            "conditions": "High blood pressure",
            "emergency_contact": "Family member, 98765 43210",
        },
    )
    assert saved.status_code == 200
    body = saved.json()
    assert body["exists"] is True
    assert body["consent"] is True
    assert body["profile"]["full_name"] == "Demo Patient"
    assert body["profile"]["age"] == 46
    assert body["profile"]["blood_group"] == "B+"

    # Turning consent off clears the health details.
    withdrawn = client.put("/api/profile", json={"consent": False, "full_name": "Should Not Be Stored", "age": 46}).json()
    assert withdrawn["consent"] is False
    assert withdrawn["profile"]["full_name"] == ""
    assert withdrawn["profile"]["age"] is None

    # Save again, create a plan, then delete all personal data.
    client.put("/api/profile", json={"consent": True, "full_name": "Demo Patient", "age": 46})
    plan = client.post("/api/plans", json={"title": "Plan to be erased", "treatment_id": "blood_count", "city": "indore", "budget": 3000}).json()
    deleted = client.delete("/api/profile")
    assert deleted.status_code == 200
    assert deleted.json()["deleted"] is True
    assert deleted.json()["plans_deleted"] >= 1

    after = client.get("/api/profile").json()
    assert after["exists"] is False
    assert after["consent"] is False
    assert client.get(f"/api/plans/{plan['id']}").status_code == 404

    # Invalid values are rejected.
    bad = client.put("/api/profile", json={"consent": True, "age": 500})
    assert bad.status_code == 422
