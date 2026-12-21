"""Security, rate-limit, migration, backup/restore, and 13-step E2E journey tests."""
from __future__ import annotations

import base64
import shutil
import sqlite3
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect

from app.database import Base, SessionLocal, init_db
from app.main import app
from app.models import AdminAuditLog, TriageLog, User
from app.rate_limit import reset_rate_limits

init_db()
client = TestClient(app)


def _register_and_login(email: str, name: str, password: str = "StrongPass123!", tier: str = "premium") -> dict[str, str]:
    reset_rate_limits()
    reg = client.post("/api/auth/register", json={"name": name, "email": email, "password": password})
    assert reg.status_code in (200, 201, 409)
    with SessionLocal() as db:
        u = db.query(User).filter(User.email == email).first()
        assert u is not None
        u.subscription_tier = tier
        db.commit()
    login = client.post("/api/auth/login", json={"email": email, "password": password})
    assert login.status_code == 200
    return dict(login.cookies)


def test_security_headers_cors_csrf_and_size_guard():
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.headers.get("X-Content-Type-Options") == "nosniff"
    assert res.headers.get("X-Frame-Options") == "SAMEORIGIN"

    # Cross-origin unsafe POST rejected with 403
    csrf = client.post(
        "/api/auth/login",
        headers={"Origin": "https://evil-attacker.example"},
        json={"email": "x@example.com", "password": "bad"},
    )
    assert csrf.status_code == 403

    # Oversized Content-Length rejected with 413
    oversized = client.post(
        "/api/reports/read",
        headers={"Content-Length": str(20 * 1024 * 1024)},
        json={"text": "Hemoglobin: 12 g/dL"},
    )
    assert oversized.status_code == 413


def test_weak_password_rate_limit_and_failed_login_audit():
    reset_rate_limits()
    weak = client.post(
        "/api/auth/register",
        json={"name": "Weak User", "email": "weak_pw@example.com", "password": "12345678"},
    )
    assert weak.status_code == 422

    # Trigger failed login audit log & rate limit (20 allowed/min, 21st -> 429)
    for _ in range(20):
        r = client.post("/api/auth/login", json={"email": "nonexistent@example.com", "password": "WrongPassword1!"})
        assert r.status_code == 401
    limited = client.post("/api/auth/login", json={"email": "nonexistent@example.com", "password": "WrongPassword1!"})
    assert limited.status_code == 429
    assert "Retry-After" in limited.headers
    reset_rate_limits()

    with SessionLocal() as db:
        audit = (
            db.query(AdminAuditLog)
            .filter(AdminAuditLog.modified_table == "auth", AdminAuditLog.operation == "login_failed")
            .order_by(AdminAuditLog.id.desc())
            .first()
        )
        assert audit is not None
        assert "WrongPassword1!" not in str(audit.new_value)


def test_journey_upload_magic_bytes_and_analytics_pii_redaction():
    c = _register_and_login("sec_journey@example.com", "Security Journey User")
    j = client.post("/api/journeys", cookies=c, json={"title": "Ortho Journey", "condition": "Knee"}).json()
    jid = j["id"]

    # Spoofed PDF bytes rejected with 422
    spoof = client.post(
        f"/api/journeys/{jid}/documents/upload",
        cookies=c,
        json={
            "title": "Fake PDF",
            "document_type": "report",
            "file_name": "evil.pdf",
            "mime_type": "application/pdf",
            "content_base64": base64.b64encode(b"<script>alert(1)</script>").decode(),
        },
    )
    assert spoof.status_code == 422

    # Analytics PII redaction
    with SessionLocal() as db:
        db.add(
            TriageLog(
                query="Call me at 9876543210 or patient.test@example.com for knee pain",
                language="en",
                city="Indore",
                top_specialty="orthopedics",
                confidence=0.12,
                emergency=False,
                alternates=[],
            )
        )
        db.commit()

    admin_c = _register_and_login("sec_admin_check@example.com", "Sec Admin")
    with SessionLocal() as db:
        u = db.query(User).filter(User.email == "sec_admin_check@example.com").first()
        assert u is not None
        u.role = "admin"
        db.commit()
    an = client.get("/api/admin/analytics", cookies=admin_c)
    assert an.status_code == 200
    joined = " ".join(an.json()["low_confidence_queries"])
    assert "9876543210" not in joined
    assert "patient.test@example.com" not in joined


def test_clean_db_migration_and_sqlite_backup_restore(tmp_path: Path):
    # 1. Fresh DB schema creation & idempotency
    clean_db = tmp_path / "clean.db"
    eng = create_engine(f"sqlite:///{clean_db}")
    Base.metadata.create_all(bind=eng)
    Base.metadata.create_all(bind=eng)  # repeated execution safe
    tables = set(inspect(eng).get_table_names())
    assert {"users", "medical_documents", "treatment_journeys", "agent_sessions"}.issubset(tables)
    eng.dispose()

    # 2. Backup & restore test on a copy of trace.db
    src_db = Path(__file__).resolve().parents[1] / "trace.db"
    if src_db.exists():
        backup_db = tmp_path / "backup.db"
        restored_db = tmp_path / "restored.db"
        with sqlite3.connect(src_db) as src, sqlite3.connect(backup_db) as dst:
            src.backup(dst)
        shutil.copy2(backup_db, restored_db)
        with sqlite3.connect(src_db) as s_conn, sqlite3.connect(restored_db) as r_conn:
            src_users = s_conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
            res_users = r_conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
            assert src_users == res_users


def test_full_13_step_e2e_patient_journey():
    reset_rate_limits()
    p1 = _register_and_login("e2e_p1@example.com", "E2E Patient 1")
    p2 = _register_and_login("e2e_p2@example.com", "E2E Patient 2")

    # Step 2: Profile & Step 11: Family isolation
    assert client.put("/api/profile", cookies=p1, json={"consent": True, "age": 55, "city": "Indore"}).status_code == 200
    fam = client.post("/api/profile/family", cookies=p1, json={"full_name": "Father E2E", "relation": "father", "age": 72}).json()
    assert client.delete(f"/api/profile/family/{fam['member']['id']}", cookies=p2).status_code == 404

    # Step 3 & 4: Search hospitals & Compare
    hosps = client.get("/api/hospitals?city=indore").json()["items"]
    assert len(hosps) >= 2
    cmp_res = client.post("/api/compare", json={"treatment_id": "knee_replacement", "hospital_ids": [hosps[0]["id"], hosps[1]["id"]], "city": "indore", "room_class": "semi_private"})
    assert cmp_res.status_code == 200

    # Step 5: Shortlist ownership
    assert client.post("/api/shortlist", cookies=p1, json={"facility_id": hosps[0]["id"]}).status_code == 200
    assert len(client.get("/api/shortlist", cookies=p2).json()["facility_ids"]) == 0

    # Step 6: Care Plan & Public Share Token (no PII)
    plan_res = client.post("/api/plans", cookies=p1, json={"title": "E2E Knee Plan", "treatment_id": "knee_replacement", "city": "indore"})
    assert plan_res.status_code == 201
    assert plan_res.json()["treatment_id"] == "knee_replacement"
    share = client.post("/api/shared/compare", cookies=p1, json={"treatment_id": "knee_replacement", "hospital_ids": [hosps[0]["id"], hosps[1]["id"]], "city": "indore"}).json()
    shared_view = TestClient(app).get(f"/api/shared/compare/{share['token']}")
    assert shared_view.status_code == 200
    assert "email" not in str(shared_view.json())

    # Step 7 & 10: Assistant & Emergency screening
    normal_chat = client.post("/api/assistant/chat", cookies=p1, json={"message": "knee pain while walking", "lang": "en"})
    assert normal_chat.status_code == 200 and normal_chat.json()["emergency"] is False
    em_chat = client.post("/api/assistant/chat", cookies=p1, json={"message": "severe chest pain and difficulty breathing", "lang": "en"})
    assert em_chat.status_code == 200 and em_chat.json()["emergency"] is True

    # Step 8 & 9: Report Reader & Bill Check
    assert client.post("/api/reports/read", cookies=p1, json={"text": "Hemoglobin: 11.2 g/dL"}).status_code == 200
    assert client.post("/api/bill-check", cookies=p1, json={"treatment_id": "knee_replacement", "city": "indore", "hospital_type": "private", "quoted_total": 180000}).status_code == 200

    # Step 12: Admin RBAC
    assert client.get("/api/admin/audit-logs", cookies=p1).status_code == 403
