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


def test_context_preservation_continuity_and_clean_switching():
    c1 = _auth("ctx_patient1@example.com")
    c2 = _auth("ctx_patient2@example.com")

    # 1. Cardiology request in Indore persists HealthcareContext
    m1 = client.post("/api/agent/message", cookies=c1, json={"surface": "patient", "message": "Find cardiology hospitals in Indore"}).json()
    assert any(card["type"] == "hospitals" for card in m1["messages"][-1]["cards"])

    ctx1 = client.get("/api/context", cookies=c1).json()["context"]
    assert ctx1["city"] == "Indore"
    assert ctx1["specialty"] == "cardiology"
    assert ctx1["provenance"]["specialty"] == "user_provided"

    # 2. Simulate selecting Apollo Hospitals Indore on HospitalDetail -> persisted in backend context
    upd = client.put(
        "/api/context",
        cookies=c1,
        json={"selected_hospital_id": 1, "selected_hospital_name": "Apollo Hospitals Indore", "workflow_stage": "hospital_detail"},
    )
    assert upd.status_code == 200
    assert upd.json()["context"]["specialty"] == "cardiology"
    assert upd.json()["context"]["selected_hospital_name"] == "Apollo Hospitals Indore"

    # 3. Context switching to Dermatology archives Cardiology in task_history without cross-contaminating
    m2 = client.post(
        "/api/agent/message",
        cookies=c1,
        json={"session_id": m1["session_id"], "surface": "patient", "message": "Actually, I want to find a dermatologist."},
    ).json()
    assert any(card["type"] == "hospitals" for card in m2["messages"][-1]["cards"])

    ctx2 = client.get("/api/context", cookies=c1).json()["context"]
    assert ctx2["specialty"] == "dermatology"
    assert ctx2["selected_hospital_name"] == ""
    assert any(h.get("specialty") == "cardiology" for h in ctx2["task_history"])

    # 4. Cross-user family member isolation on PUT /api/context
    fam = client.post("/api/profile/family", cookies=c2, json={"full_name": "Other Family", "relation": "mother"}).json()["member"]["id"]
    forbidden_fam = client.put("/api/context", cookies=c1, json={"selected_family_member_id": fam})
    assert forbidden_fam.status_code == 404

    # 5. Reset clears active task while preserving history
    rst = client.post("/api/context/reset", cookies=c1)
    assert rst.status_code == 200
    assert rst.json()["context"]["specialty"] == ""
    assert rst.json()["context"]["workflow_stage"] == "idle"
