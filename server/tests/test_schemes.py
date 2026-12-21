from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app
from app.models import GovernmentScheme, User
from app.services.scheme_engine import evaluate_scheme


client = TestClient(app)


def _login_user(email: str, name: str, role: str = "patient") -> dict[str, str]:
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


def test_scheme_catalogue_and_activation_rbac():
    res = client.get("/api/schemes")
    assert res.status_code == 200
    schemes = res.json()["schemes"]
    slugs = {s["slug"] for s in schemes}
    assert {"pmjay", "pmjay-vaya-vandana", "mp-niramayam", "jsy-maternal", "rashtriya-arogya-nidhi"}.issubset(slugs)

    mp_only = client.get("/api/schemes?state=Madhya+Pradesh").json()["schemes"]
    assert any(s["slug"] == "mp-niramayam" for s in mp_only)

    # Checklist & verification endpoints
    chk = client.get("/api/schemes/pmjay/checklist")
    assert chk.status_code == 200
    assert len(chk.json()["documents"]) >= 2

    ver = client.get("/api/schemes/pmjay/verification")
    assert ver.status_code == 200
    assert "nha.gov.in" in ver.json()["official_verification_url"]

    # Activation / deactivation is admin-only
    patient_c = _login_user("scheme_patient_rbac@example.com", "Patient")
    admin_c = _login_user("scheme_admin_rbac@example.com", "Admin", role="admin")

    assert client.patch("/api/schemes/jsy-maternal/active", cookies=patient_c, json={"is_active": False}).status_code == 403

    deact = client.patch("/api/schemes/jsy-maternal/active", cookies=admin_c, json={"is_active": False})
    assert deact.status_code == 200
    assert all(s["slug"] != "jsy-maternal" for s in client.get("/api/schemes").json()["schemes"])

    # Reactivate
    react = client.patch("/api/schemes/jsy-maternal/active", cookies=admin_c, json={"is_active": True})
    assert react.status_code == 200
    assert any(s["slug"] == "jsy-maternal" for s in client.get("/api/schemes").json()["schemes"])


def test_deterministic_rules_mandatory_alternative_state_missing_unmet_and_verified():
    with SessionLocal() as db:
        vaya = db.query(GovernmentScheme).filter(GovernmentScheme.slug == "pmjay-vaya-vandana").one()
        mp = db.query(GovernmentScheme).filter(GovernmentScheme.slug == "mp-niramayam").one()
        pmjay = db.query(GovernmentScheme).filter(GovernmentScheme.slug == "pmjay").one()

        # Missing age -> MORE_INFORMATION_REQUIRED
        res_missing = evaluate_scheme(vaya, {"state": "Madhya Pradesh"})
        assert res_missing["status"] == "MORE_INFORMATION_REQUIRED"
        assert "Age" in res_missing["missing_information"]

        # Unmet age -> CRITERIA_NOT_MATCHED
        res_unmet = evaluate_scheme(vaya, {"state": "Madhya Pradesh", "age": 45})
        assert res_unmet["status"] == "CRITERIA_NOT_MATCHED"
        assert res_unmet["evaluated_rule_version"] == vaya.rule_version

        # Age >= 70 with official portal -> OFFICIAL_VERIFICATION_REQUIRED; VERIFIED only when official_verified=True
        res_pend = evaluate_scheme(vaya, {"state": "Madhya Pradesh", "age": 72}, official_verified=False)
        assert res_pend["status"] == "OFFICIAL_VERIFICATION_REQUIRED"
        res_ver = evaluate_scheme(vaya, {"state": "Madhya Pradesh", "age": 72}, official_verified=True)
        assert res_ver["status"] == "VERIFIED"

        # State-specific rule failure (Maharashtra resident for MP Niramayam)
        res_state = evaluate_scheme(mp, {"state": "Maharashtra", "ration_card_category": "bpl"})
        assert res_state["status"] == "CRITERIA_NOT_MATCHED"

        # Alternative eligibility pathway: occupation alone matches PM-JAY even with apl_none ration card
        res_alt = evaluate_scheme(pmjay, {"state": "Madhya Pradesh", "ration_card_category": "apl_none", "occupation_category": "unorganised_worker"})
        assert res_alt["status"] == "OFFICIAL_VERIFICATION_REQUIRED"


def test_assessment_api_validation_and_patient_family_isolation():
    assert TestClient(app).post("/api/schemes/assessments/evaluate", json={"answers": {"state": "Madhya Pradesh"}}).status_code == 401

    c1 = _login_user("scheme_u1@example.com", "Scheme User 1")
    c2 = _login_user("scheme_u2@example.com", "Scheme User 2")

    # Invalid questionnaire data (negative age)
    bad = client.post(
        "/api/schemes/assessments/evaluate",
        cookies=c1,
        json={"answers": {"state": "Madhya Pradesh", "age": -5}},
    )
    assert bad.status_code == 422

    # Create family member for User 1 and verify User 2 cannot use it
    fam = client.post(
        "/api/profile/family",
        cookies=c1,
        json={"full_name": "Dada Ji", "relation": "parent", "age": 75, "city": "Indore"},
    )
    assert fam.status_code == 201
    fid = fam.json()["member"]["id"]

    cross_fam = client.post(
        "/api/schemes/assessments/evaluate",
        cookies=c2,
        json={"family_member_id": fid, "answers": {"state": "Madhya Pradesh", "age": 75}},
    )
    assert cross_fam.status_code == 404

    # Evaluate for User 1's family member
    ok = client.post(
        "/api/schemes/assessments/evaluate",
        cookies=c1,
        json={
            "family_member_id": fid,
            "answers": {"state": "Madhya Pradesh", "age": 75, "ration_card_category": "bpl"},
        },
    )
    assert ok.status_code == 201
    data = ok.json()
    assert data["summary"]["total_evaluated"] >= 5
    aid = data["assessments"][0]["id"]

    # History & ownership isolation
    hist1 = client.get("/api/schemes/assessments/history", cookies=c1)
    assert hist1.status_code == 200
    assert any(a["id"] == aid for a in hist1.json()["assessments"])

    assert client.get(f"/api/schemes/assessments/{aid}", cookies=c2).status_code == 404
    assert client.get(f"/api/schemes/assessments/{aid}", cookies=c1).status_code == 200
