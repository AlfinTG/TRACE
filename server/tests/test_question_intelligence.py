import json
from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app
from app.models import QuestionLibraryEntry, User
from app.security import hash_password
from app.services.question_intelligence import interpret_query, seed_question_library

client = TestClient(app)


def _ensure_user(email: str, role: str = "patient", tier: str = "premium") -> dict[str, str]:
    with SessionLocal() as db:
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


def test_seed_contains_all_158_questions_across_14_categories():
    with SessionLocal() as db:
        seed_question_library(db)
        rows = db.query(QuestionLibraryEntry).all()
        assert len(rows) >= 158
        cats = {r.category for r in rows}
        assert len(cats) == 14


def test_semantic_retrieval_english_hindi_hinglish_typos_and_unseen():
    with SessionLocal() as db:
        seed_question_library(db)
        # Hinglish scheme
        r1 = interpret_query("Mujhe sarkari health yojana ke baare mein batao", db, log_telemetry=False)
        assert r1["recognized"] is True
        assert r1["intent"] == "scheme"

        # Misspelled hospital query
        r2 = interpret_query("Find affordable hospitl in Indore", db, log_telemetry=False)
        assert r2["recognized"] is True
        assert r2["intent"] in ("hospitals", "cost")

        # Hinglish cost
        r3 = interpret_query("Indore mein MRI ka rate kya hai?", db, log_telemetry=False)
        assert r3["recognized"] is True
        assert r3["intent"] in ("cost", "diagnostics")

        # Hindi script query
        r4 = interpret_query("सरकारी स्वास्थ्य योजना के बारे में बताएं", db, log_telemetry=False)
        assert r4["recognized"] is True
        assert r4["intent"] == "scheme"

        # Honest gap notes for insurance / prescription
        r5 = interpret_query("Meri insurance claim reject ho gayi, ab kya karun?", db, log_telemetry=False)
        assert r5["recognized"] is True
        assert r5["intent"] == "insurance"
        assert r5["honest_gap_note"] is not None


def test_guided_assistant_interpret_and_ai_coordinator_hinglish_flows():
    # Guided assistant guest interpret endpoint
    g = client.post("/api/assistant/interpret", json={"message": "Papa ke operation ka kitna kharcha aayega?"})
    assert g.status_code == 200
    assert g.json()["recognized"] is True
    assert g.json()["intent"] in ("cost", "scheme")

    # AI Coordinator Hinglish hospital & emergency flows
    c = _ensure_user("qi_patient@example.com", role="patient", tier="premium")
    h1 = client.post("/api/agent/message", cookies=c, json={"surface": "patient", "message": "Indore mein achha aur sasta hospital batao"}).json()
    assert any(card["type"] == "hospitals" for card in h1["messages"][-1]["cards"])

    ins = client.post("/api/agent/message", cookies=c, json={"surface": "patient", "message": "Meri insurance claim reject ho gayi, ab kya karun?"}).json()
    assert "cashless" in ins["messages"][-1]["content"].lower()

    emg = client.post("/api/agent/message", cookies=c, json={"surface": "patient", "message": "My father has chest pain. What should I do?"}).json()
    assert any(card["type"] == "emergency" for card in emg["messages"][-1]["cards"])


def test_admin_question_library_rbac_import_preview_versioning_and_rollback():
    patient_c = _ensure_user("qi_nonadmin@example.com", role="patient", tier="free")
    denied = client.get("/api/admin/question-library", cookies=patient_c)
    assert denied.status_code in (401, 403)

    admin_c = _ensure_user("qi_admin@example.com", role="admin", tier="premium")
    lst = client.get("/api/admin/question-library?category=Emergency+%26+urgent+care", cookies=admin_c)
    assert lst.status_code == 200
    assert lst.json()["filtered_count"] == 10

    # Test AI sandbox
    tst = client.post("/api/admin/question-library/test", cookies=admin_c, json={"query": "Where is the nearest emergency hospital?"})
    assert tst.status_code == 200
    assert tst.json()["intent"] == "emergency"

    # Upload preview (1 valid + 1 duplicate)
    payload = json.dumps([
        {"category": "Care planning & follow-up", "intent": "care_plan", "question_text": "What physiotherapy exercises should I ask about after knee surgery?"},
        {"category": "Emergency & urgent care", "intent": "emergency", "question_text": "Where is the nearest emergency hospital?"},
    ]).encode("utf-8")
    prev = client.post(
        "/api/admin/question-library/upload-preview",
        cookies=admin_c,
        files={"file": ("extra.json", payload, "application/json")},
    )
    assert prev.status_code == 200
    pdata = prev.json()
    assert len(pdata["valid"]) == 1
    assert len(pdata["duplicates"]) == 1

    # Commit import
    comm = client.post(
        "/api/admin/question-library/upload-commit",
        cookies=admin_c,
        json={
            "filename": pdata["filename"],
            "file_format": pdata["file_format"],
            "entries": pdata["valid"],
            "skipped_duplicates": len(pdata["duplicates"]),
            "error_count": len(pdata["errors"]),
        },
    )
    assert comm.status_code == 200
    assert comm.json()["added"] == 1

    # Rollback to v1
    rb = client.post("/api/admin/question-library/rollback/1", cookies=admin_c)
    assert rb.status_code == 200
    assert rb.json()["entry_count"] == 158
