import uuid
from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app
from app.models import User
from app.security import hash_password

client = TestClient(app)


def _auth(email: str, tier: str = "premium") -> dict[str, str]:
    with SessionLocal() as db:
        u = db.query(User).filter(User.email == email).first()
        if not u:
            u = User(
                name=email.split("@")[0],
                email=email,
                password_hash=hash_password("StrongPassword123!"),
                role="patient",
                subscription_tier=tier,
            )
            db.add(u)
        else:
            u.subscription_tier = tier
        db.commit()
    r = client.post("/api/auth/login", json={"email": email, "password": "StrongPassword123!"})
    assert r.status_code == 200
    return dict(r.cookies)


def test_phr_history_family_consent_revocation_and_isolation():
    c1 = _auth("care_user1@example.com")
    c2 = _auth("care_user2@example.com")

    # Add father + child (minor auto-flagged)
    f_res = client.post(
        "/api/profile/family",
        cookies=c1,
        json={"full_name": "Ramesh Kumar", "relation": "father", "age": 66, "city": "Indore", "blood_group": "B+"},
    )
    assert f_res.status_code == 201
    father_id = f_res.json()["member"]["id"]
    assert f_res.json()["member"]["is_minor"] is False

    ch_res = client.post(
        "/api/profile/family",
        cookies=c1,
        json={"full_name": "Aarav Kumar", "relation": "child", "age": 8, "city": "Indore"},
    )
    assert ch_res.status_code == 201
    assert ch_res.json()["member"]["is_minor"] is True

    # Add PHR history entry for father
    h_res = client.post(
        "/api/phr/history",
        cookies=c1,
        json={
            "family_member_id": father_id,
            "entry_type": "condition",
            "title": "Hypertension",
            "source_type": "clinician_confirmed",
        },
    )
    assert h_res.status_code == 201

    # Cross-user isolation: user2 cannot view or edit user1's family or PHR
    iso_fam = client.patch(f"/api/profile/family/{father_id}", cookies=c2, json={"city": "Bhopal"})
    assert iso_fam.status_code == 404
    iso_phr = client.get(f"/api/phr/records?family_member_id={father_id}", cookies=c2)
    assert iso_phr.status_code == 404

    # Revoke consent -> PHR access blocked (403)
    rev = client.post(f"/api/profile/family/{father_id}/revoke", cookies=c1)
    assert rev.status_code == 200
    assert rev.json()["member"]["consent_granted"] is False
    blocked = client.get(f"/api/phr/records?family_member_id={father_id}", cookies=c1)
    assert blocked.status_code == 403

    # Re-grant consent -> PHR accessible again
    gr = client.post(f"/api/profile/family/{father_id}/consent", cookies=c1)
    assert gr.status_code == 200

    # Upload a PNG/PDF document via Document Intelligence and verify PHR records returns it cleanly
    uid = uuid.uuid4().hex
    up = client.post(
        "/api/documents/upload?wait=true",
        cookies=c1,
        files={"file": (f"father_lab_{uid}.pdf", f"%PDF-1.4\n%{uid}\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n".encode(), "application/pdf")},
        data={"title": "Father CBC", "family_member_id": str(father_id), "consent_granted": "true"},
    )
    assert up.status_code in (200, 201)

    ok = client.get(f"/api/phr/records?family_member_id={father_id}", cookies=c1)
    assert ok.status_code == 200
    assert len(ok.json()["history"]) >= 1
    assert len(ok.json()["documents"]) >= 1


def test_appointments_idempotency_reschedule_cancel_and_reminders():
    c = _auth("appt_user@example.com")
    idem = f"appt_idem_{uuid.uuid4().hex[:10]}"

    a1 = client.post(
        "/api/appointments",
        cookies=c,
        json={
            "doctor_name": "Dr. Mehta",
            "specialty": "cardiology",
            "preferred_date": "2026-12-28",
            "preferred_time": "10:30",
            "idempotency_key": idem,
        },
    )
    assert a1.status_code == 201
    appt = a1.json()["appointment"]
    assert appt["status"] == "requested"
    assert appt["booking_mode"] == "manual_request"
    assert len(appt["reminders"]) == 1

    # Duplicate idempotency key prevents duplicate booking
    a_dup = client.post(
        "/api/appointments",
        cookies=c,
        json={
            "doctor_name": "Dr. Mehta",
            "specialty": "cardiology",
            "preferred_date": "2026-12-28",
            "preferred_time": "10:30",
            "idempotency_key": idem,
        },
    )
    assert a_dup.status_code == 201
    assert a_dup.json()["duplicate_prevented"] is True
    assert a_dup.json()["appointment"]["id"] == appt["id"]

    # Reschedule
    rs = client.patch(f"/api/appointments/{appt['id']}", cookies=c, json={"preferred_date": "2026-12-30", "preferred_time": "11:00"})
    assert rs.status_code == 200
    assert rs.json()["appointment"]["status"] == "rescheduled"

    # Cancel
    cn = client.post(f"/api/appointments/{appt['id']}/cancel", cookies=c)
    assert cn.status_code == 200
    assert cn.json()["appointment"]["status"] == "cancelled"


def test_ai_coordinator_unified_father_cardiologist_journey_requires_approval():
    c = _auth("unified_agent@example.com", tier="premium")
    client.post("/api/profile/family", cookies=c, json={"full_name": "Suresh Verma", "relation": "father", "age": 64, "city": "Indore"})

    res = client.post(
        "/api/agent/message",
        cookies=c,
        json={"surface": "patient", "message": "My father needs to visit a cardiologist in Indore. His previous reports are with me."},
    )
    assert res.status_code == 201
    data = res.json()
    last_msg = data["messages"][-1]
    card_types = {card["type"] for card in last_msg["cards"]}
    assert "phr_summary" in card_types
    assert "hospitals" in card_types
    assert "approval" in card_types
