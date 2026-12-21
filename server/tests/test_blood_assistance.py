import uuid
from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app
from app.models import User
from app.security import hash_password
from app.services.blood_intelligence import parse_blood_component, parse_blood_group, seed_blood_banks
from app.services.question_intelligence import seed_question_library

client = TestClient(app)


def _auth(email: str, role: str = "patient", tier: str = "premium") -> dict[str, str]:
    with SessionLocal() as db:
        seed_blood_banks(db)
        seed_question_library(db)
        u = db.query(User).filter(User.email == email).first()
        if not u:
            u = User(
                name=email.split("@")[0],
                email=email,
                password_hash=hash_password("StrongPassword123!"),
                role=role,
                subscription_tier=tier,
            )
            db.add(u)
        else:
            u.role = role
            u.subscription_tier = tier
        db.commit()
    r = client.post("/api/auth/login", json={"email": email, "password": "StrongPassword123!"})
    assert r.status_code == 200
    return dict(r.cookies)


def test_blood_group_and_component_parsing():
    assert parse_blood_group("Indore mein O negative blood kahan milega?") == "O-"
    assert parse_blood_group("Need O-ve urgently") == "O-"
    assert parse_blood_group("O minus blood required") == "O-"
    assert parse_blood_group("O nakaratmak blood chahiye") == "O-"
    assert parse_blood_group("B+ve blood needed") == "B+"
    assert parse_blood_group("AB positive") == "AB+"
    assert parse_blood_component("Need platelets for dengue") == "platelets"
    assert parse_blood_component("Packed red blood cells PRBC") == "prbc"
    assert parse_blood_component("Need FFP plasma") == "plasma"


def test_blood_bank_discovery_pin_and_near_hospital_honesty():
    res = client.get("/api/blood/banks?city=Indore&blood_group=O-&component=platelets")
    assert res.status_code == 200
    data = res.json()
    assert data["live_integration_available"] is False
    assert data["count"] >= 3
    first = data["blood_banks"][0]
    assert first["phone"]
    assert first["directions_url"].startswith("https://www.google.com/maps")
    assert first["verification_status"] in ("requires_confirmation", "recently_updated", "live_verified")

    near = client.get("/api/blood/banks?city=Bhopal&q=AIIMS%20Bhopal")
    assert near.status_code == 200
    assert any(b["distance_km"] == 0.0 for b in near.json()["blood_banks"])


def test_donor_privacy_consent_verification_and_blood_request_lifecycle():
    donor_c = _auth("blood_donor@example.com")
    patient_c = _auth("blood_requester@example.com")

    reg = client.post(
        "/api/blood/donors/register",
        cookies=donor_c,
        json={
            "blood_group": "O+",
            "city": "Bhopal",
            "preferred_areas": ["Saket Nagar", "MP Nagar"],
            "phone": "9876543210",
            "available": True,
            "consent_granted": True,
            "eligibility_ack": True,
        },
    )
    assert reg.status_code == 201
    assert reg.json()["donor"]["phone_masked"] == "******3210"
    assert "9876543210" not in str(reg.json())

    ver = client.post("/api/blood/donors/verify-phone", cookies=donor_c, json={"code": "123456"})
    assert ver.status_code == 200
    assert ver.json()["phone_verified"] is True

    # Privacy-safe donor search: returns count & areas, NEVER personal phone/address
    ds = client.get("/api/blood/donors/search?blood_group=O%2B&city=Bhopal", cookies=patient_c)
    assert ds.status_code == 200
    assert ds.json()["matching_consented_donors"] >= 1
    assert "9876543210" not in str(ds.json())

    # Blood request creation with idempotency
    idem = f"blood_idem_{uuid.uuid4().hex[:8]}"
    req1 = client.post(
        "/api/blood/requests",
        cookies=patient_c,
        json={
            "blood_group": "O+",
            "component": "whole_blood",
            "city": "Bhopal",
            "hospital_name": "AIIMS Bhopal",
            "urgency": "emergency",
            "idempotency_key": idem,
        },
    )
    assert req1.status_code == 201
    req_id = req1.json()["request"]["id"]
    assert req1.json()["request"]["status"] == "submitted"

    dup = client.post(
        "/api/blood/requests",
        cookies=patient_c,
        json={"blood_group": "O+", "city": "Bhopal", "idempotency_key": idem},
    )
    assert dup.status_code == 201
    assert dup.json()["duplicate_prevented"] is True

    # Donor voluntarily responds
    resp = client.post(f"/api/blood/requests/{req_id}/respond", cookies=donor_c, json={"response_status": "interested", "note": "Can coordinate"})
    assert resp.status_code == 200
    assert resp.json()["request_status"] == "response_received"

    # Donor revokes consent -> removed from future matching
    rev = client.post("/api/blood/donors/revoke", cookies=donor_c)
    assert rev.status_code == 200
    assert rev.json()["consent_granted"] is False

    # Abuse report & cancel
    ab = client.post("/api/blood/abuse", cookies=patient_c, json={"target_type": "request", "target_id": req_id, "reason": "Spam check"})
    assert ab.status_code == 201
    cn = client.post(f"/api/blood/requests/{req_id}/cancel", cookies=patient_c)
    assert cn.status_code == 200
    assert cn.json()["request"]["status"] == "cancelled"


def test_universal_assistant_ai_coordinator_and_admin_blood_oversight():
    # 1. Guided Assistant interpret & blood-help
    i1 = client.post("/api/assistant/interpret", json={"message": "Indore mein O negative blood kahan milega?"})
    assert i1.status_code == 200
    assert i1.json()["intent"] == "blood_assistance"
    assert i1.json()["extracted_entities"]["blood_group"] == "O-"

    bh = client.post("/api/assistant/blood-help", json={"message": "Indore mein O negative blood kahan milega?"})
    assert bh.status_code == 200
    assert bh.json()["blood_group"] == "O-"
    assert bh.json()["city"] == "Indore"
    assert len(bh.json()["blood_banks"]) >= 3

    # 2. AI Coordinator urgent follow-up + approval-first blood request
    c = _auth("blood_agent@example.com", tier="premium")
    m1 = client.post("/api/agent/message", cookies=c, json={"surface": "patient", "message": "My father needs B positive blood urgently."}).json()
    assert m1["clarification"] is True
    assert "city" in m1["messages"][-1]["content"].lower()
    m2 = client.post("/api/agent/message", cookies=c, json={"session_id": m1["session_id"], "surface": "patient", "message": "Indore"}).json()
    card_types = {card["type"] for card in m2["messages"][-1]["cards"]}
    assert "blood_banks" in card_types
    assert "approval" in card_types

    # 3. Admin RBAC & oversight
    assert client.get("/api/admin/blood/overview", cookies=c).status_code in (401, 403)
    adm = _auth("blood_admin@example.com", role="admin", tier="premium")
    ov = client.get("/api/admin/blood/overview", cookies=adm)
    assert ov.status_code == 200
    bank_id = ov.json()["blood_banks"][0]["id"]
    upd = client.patch(f"/api/admin/blood/banks/{bank_id}", cookies=adm, json={"verification_status": "recently_updated"})
    assert upd.status_code == 200
    assert upd.json()["verification_status"] == "recently_updated"
    client.patch(f"/api/admin/blood/banks/{bank_id}", cookies=adm, json={"verification_status": "requires_confirmation"})
