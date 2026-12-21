import base64

from fastapi.testclient import TestClient

from app.main import app


client = TestClient(app)


def _login_user(email: str, name: str) -> dict[str, str]:
    reg = client.post(
        "/api/auth/register",
        json={"name": name, "email": email, "password": "StrongPassword123!"},
    )
    assert reg.status_code in (200, 201, 409)
    login = client.post("/api/auth/login", json={"email": email, "password": "StrongPassword123!"})
    assert login.status_code == 200
    return dict(login.cookies)


def test_treatment_journey_full_lifecycle_and_isolation():
    # Unauthenticated access rejected
    assert TestClient(app).get("/api/journeys").status_code == 401

    c1 = _login_user("journey_u1@example.com", "Journey User 1")
    c2 = _login_user("journey_u2@example.com", "Journey User 2")

    hospitals = client.get("/api/hospitals?city=Indore").json()["items"]
    hid = hospitals[0]["id"]

    # Create journey
    created = client.post(
        "/api/journeys",
        cookies=c1,
        json={
            "title": "Knee Replacement Journey",
            "condition": "Osteoarthritis",
            "treatment_slug": "knee_replacement",
            "hospital_id": hid,
            "doctor_name": "Dr. Mehta",
            "start_date": "2026-12-21",
            "status": "planned",
            "description": "Pre-op to rehab",
        },
    )
    assert created.status_code == 201
    jid = created.json()["id"]
    assert created.json()["hospital_name"] == hospitals[0]["name"]

    # Retrieve patient journeys
    listed = client.get("/api/journeys", cookies=c1)
    assert listed.status_code == 200
    assert any(j["id"] == jid for j in listed.json()["journeys"])

    # Prevent access to another patient's journey
    assert client.get(f"/api/journeys/{jid}", cookies=c2).status_code == 404
    assert client.patch(f"/api/journeys/{jid}/status", cookies=c2, json={"status": "ongoing"}).status_code == 404

    # Update journey status & invalid status handling
    assert client.patch(f"/api/journeys/{jid}/status", cookies=c1, json={"status": "invalid"}).status_code == 422
    st = client.patch(f"/api/journeys/{jid}/status", cookies=c1, json={"status": "ongoing"})
    assert st.status_code == 200
    assert st.json()["status"] == "ongoing"

    # Milestones: add, complete, progress
    m1 = client.post(
        f"/api/journeys/{jid}/milestones",
        cookies=c1,
        json={"title": "Initial Consultation", "category": "initial_consultation", "scheduled_date": "2026-12-22"},
    )
    assert m1.status_code == 201
    mid1 = m1.json()["id"]

    m2 = client.post(
        f"/api/journeys/{jid}/milestones",
        cookies=c1,
        json={"title": "MRI Scan", "category": "blood_tests_scans", "scheduled_date": "2026-12-24"},
    )
    assert m2.status_code == 201

    comp = client.post(f"/api/journeys/{jid}/milestones/{mid1}/complete", cookies=c1)
    assert comp.status_code == 200
    assert comp.json()["status"] == "completed"

    # Appointments: create & reschedule
    ap = client.post(
        f"/api/journeys/{jid}/appointments",
        cookies=c1,
        json={"doctor_name": "Dr. Mehta", "appointment_date": "2026-12-23", "appointment_time": "10:30 AM"},
    )
    assert ap.status_code == 201
    aid = ap.json()["id"]

    resched = client.patch(
        f"/api/journeys/{jid}/appointments/{aid}",
        cookies=c1,
        json={"appointment_date": "2026-12-25", "status": "rescheduled"},
    )
    assert resched.status_code == 200
    assert resched.json()["status"] == "rescheduled"

    # Expenses: add, update, summary vs indicative estimate
    ex1 = client.post(
        f"/api/journeys/{jid}/expenses",
        cookies=c1,
        json={"title": "Consultation Fee", "category": "consultation_fees", "amount": 1200, "milestone_id": mid1},
    )
    assert ex1.status_code == 201
    eid1 = ex1.json()["id"]

    ex2 = client.post(
        f"/api/journeys/{jid}/expenses",
        cookies=c1,
        json={"title": "Blood Panel", "category": "diagnostic_tests", "amount": 2500},
    )
    assert ex2.status_code == 201

    upd = client.patch(f"/api/journeys/{jid}/expenses/{eid1}", cookies=c1, json={"amount": 1500})
    assert upd.status_code == 200

    summary = client.get(f"/api/journeys/{jid}/expenses/summary", cookies=c1)
    assert summary.status_code == 200
    sdata = summary.json()
    assert sdata["total_actual"] == 4000
    assert sdata["estimate"] is not None
    assert sdata["estimate"]["low"] <= sdata["estimate"]["mid"] <= sdata["estimate"]["high"]

    # Documents: associate reference + private upload + secure download isolation
    doc_ref = client.post(
        f"/api/journeys/{jid}/documents",
        cookies=c1,
        json={"title": "Prescription", "document_type": "prescription", "document_reference": "ref:rx-101"},
    )
    assert doc_ref.status_code == 201

    raw_b64 = base64.b64encode(b"Hemoglobin 13.5 g/dL").decode()
    doc_up = client.post(
        f"/api/journeys/{jid}/documents/upload",
        cookies=c1,
        json={
            "title": "Lab Report",
            "document_type": "blood_test_report",
            "file_name": "cbc.txt",
            "mime_type": "text/plain",
            "content_base64": raw_b64,
        },
    )
    assert doc_up.status_code == 201
    did = doc_up.json()["id"]

    assert client.get(f"/api/journeys/{jid}/documents/{did}/download", cookies=c2).status_code == 404
    dl = client.get(f"/api/journeys/{jid}/documents/{did}/download", cookies=c1)
    assert dl.status_code == 200
    assert b"Hemoglobin 13.5" in dl.content

    # Clean up uploaded doc & journey
    assert client.delete(f"/api/journeys/{jid}/documents/{did}", cookies=c1).status_code == 200
    assert client.delete(f"/api/journeys/{jid}", cookies=c1).status_code == 200
