from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app
from app.models import User


client = TestClient(app)


def _register_and_login(email: str, name: str = "Test Patient", role: str = "patient") -> dict[str, str]:
    reg = client.post(
        "/api/auth/register",
        json={"name": name, "email": email, "password": "StrongPassword123!"},
    )
    assert reg.status_code in (200, 201, 409)
    if role != "patient":
        with SessionLocal() as db:
            u = db.query(User).filter(User.email == email).first()
            assert u is not None
            u.role = role
            db.commit()
    login = client.post("/api/auth/login", json={"email": email, "password": "StrongPassword123!"})
    assert login.status_code == 200
    return dict(login.cookies)


def test_profile_and_family_isolation():
    c1 = _register_and_login("p01_user1@example.com", "User One")
    c2 = _register_and_login("p01_user2@example.com", "User Two")

    put_res = client.put(
        "/api/profile",
        cookies=c1,
        json={
            "consent": True,
            "full_name": "Aarav Sharma",
            "age": 34,
            "sex": "Male",
            "city": "Bhopal",
            "phone": "9876543210",
            "insurance_provider": "Star Health",
            "policy_type": "private_insurance",
            "conditions": "Asthma",
        },
    )
    assert put_res.status_code == 200
    assert put_res.json()["profile"]["city"] == "Bhopal"
    assert put_res.json()["profile"]["insurance_provider"] == "Star Health"

    # User 2 cannot see User 1's profile
    other = client.get("/api/profile", cookies=c2)
    assert other.status_code == 200
    assert other.json()["profile"] is None

    # Family member CRUD & isolation
    fam_add = client.post(
        "/api/profile/family",
        cookies=c1,
        json={"full_name": "Meera Sharma", "relation": "parent", "age": 62, "city": "Bhopal"},
    )
    assert fam_add.status_code == 201
    mid = fam_add.json()["member"]["id"]

    assert client.delete(f"/api/profile/family/{mid}", cookies=c2).status_code == 404
    assert client.delete(f"/api/profile/family/{mid}", cookies=c1).status_code == 200


def test_shortlist_and_shared_comparison():
    c1 = _register_and_login("p02_user@example.com", "Shortlist User")
    hospitals = client.get("/api/hospitals?city=Indore").json()["items"]
    assert len(hospitals) >= 2
    fid1, fid2 = hospitals[0]["id"], hospitals[1]["id"]

    add = client.post("/api/shortlist", cookies=c1, json={"facility_id": fid1})
    assert add.status_code == 200
    listed = client.get("/api/shortlist", cookies=c1).json()["facility_ids"]
    assert fid1 in listed

    share = client.post(
        "/api/shared/compare",
        json={"treatment_id": "knee_replacement", "city": "Indore", "room_class": "semi_private", "priority": "lowest_cost", "hospital_ids": [fid1, fid2]},
    )
    assert share.status_code == 200
    token = share.json()["token"]

    # Public read-only access without cookies
    pub = client.get(f"/api/shared/compare/{token}")
    assert pub.status_code == 200
    assert len(pub.json()["results"]) == 2

    rem = client.delete(f"/api/shortlist/{fid1}", cookies=c1)
    assert rem.status_code == 200
    assert fid1 not in client.get("/api/shortlist", cookies=c1).json()["facility_ids"]


def test_care_plan_persistence():
    c1 = _register_and_login("p03_user@example.com", "Plan User")
    hospitals = client.get("/api/hospitals?city=Indore").json()["items"]
    fid = hospitals[0]["id"]
    create = client.post(
        "/api/plans",
        cookies=c1,
        json={"title": "Knee Surgery Plan", "treatment_id": "knee_replacement", "facility_id": fid, "city": "Indore", "room_class": "semi_private", "budget": 180000},
    )
    assert create.status_code in (200, 201)
    pid = create.json()["id"]

    detail = client.get(f"/api/plans/{pid}", cookies=c1)
    assert detail.status_code == 200
    plan = detail.json()
    assert "expected_nights" in plan
    assert "estimated_range" in plan


def test_bill_check_v2_and_report_reader_v2():
    bill = client.post(
        "/api/bill-check",
        json={
            "treatment_id": "knee_replacement",
            "city": "Indore",
            "hospital_type": "private",
            "quoted_total": 450600,
            "lines": [
                {"label": "Knee replacement", "amount": 450000},
                {"label": "General consultation", "amount": 600},
            ],
        },
    )
    assert bill.status_code == 200
    bdata = bill.json()
    assert len(bdata["lines_checked"]) == 2
    assert "potential_savings" in bdata

    cbc_text = "\n".join(
        [
            "Hemoglobin: 9.2 g/dL",
            "WBC: 14500 /uL",
            "Platelets: 110000 /uL",
            "Fasting Glucose: 142 mg/dL",
            "Creatinine: 1.0 mg/dL",
            "TSH: 3.1 mIU/L",
        ]
    )
    rep = client.post("/api/reports/read", json={"text": cbc_text, "language": "en"})
    assert rep.status_code == 200
    rdata = rep.json()
    assert rdata["total_count"] >= 6
    assert rdata["abnormal_count"] >= 3
    assert rdata["disclaimer"]


def test_emergency_red_flags_and_endpoint():
    for phrase in ["high fever with confusion", "snake bite on leg", "serious accident bleeding"]:
        res = client.post("/api/assistant/chat", json={"message": phrase, "lang": "en", "city": "Indore"})
        assert res.status_code == 200
        assert res.json()["emergency"] is True

    em = client.get("/api/emergency?city=Indore")
    assert em.status_code == 200
    edata = em.json()
    assert edata["emergency_numbers"]["national"] == "112"
    assert edata["emergency_numbers"]["ambulance"] == "108"
    assert len(edata["items"]) >= 1


def test_cost_band_ordering():
    est = client.post(
        "/api/estimate",
        json={"treatment_id": "knee_replacement", "city": "Indore", "hospital_type": "private", "room_class": "semi_private"},
    )
    assert est.status_code == 200
    d = est.json()
    assert d["low"] <= d["mid"] <= d["high"]


def test_admin_rbac_feedback_and_audit():
    patient_c = _register_and_login("p13_patient@example.com", "Patient")
    admin_c = _register_and_login("p13_admin@example.com", "Admin", role="admin")

    assert client.get("/api/admin/users", cookies=patient_c).status_code == 403
    assert client.get("/api/admin/audit-logs", cookies=patient_c).status_code == 403

    assert client.get("/api/admin/users", cookies=admin_c).status_code == 200
    assert client.get("/api/admin/analytics", cookies=admin_c).status_code == 200
    assert client.get("/api/admin/audit-logs", cookies=admin_c).status_code == 200

    fb = client.post(
        "/api/assistant/feedback",
        cookies=patient_c,
        json={"question": "knee pain", "vote": "up", "comment": "Helpful", "model_version": "triage_v2"},
    )
    assert fb.status_code == 200
    assert client.get("/api/admin/feedback", cookies=admin_c).status_code == 200
