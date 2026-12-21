import io
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

from app.database import SessionLocal, init_db
from app.main import app
from app.models import MedicalDocument, User
from app.services.document_intelligence.storage import DOCS_UPLOAD_ROOT

init_db()
client = TestClient(app)


def _login(email: str, name: str, tier: str = "premium") -> dict[str, str]:
    reg = client.post(
        "/api/auth/register",
        json={"name": name, "email": email, "password": "StrongPassword123!"},
    )
    assert reg.status_code in (200, 201, 409)
    with SessionLocal() as db:
        u = db.query(User).filter(User.email == email).first()
        assert u is not None
        u.subscription_tier = tier
        db.commit()
    login = client.post("/api/auth/login", json={"email": email, "password": "StrongPassword123!"})
    assert login.status_code == 200
    return dict(login.cookies)


def _make_synthetic_pdf(text: str) -> bytes:
    """Build a valid minimal 1-page PDF containing text."""
    escaped = text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    lines = escaped.split("\n")
    stream_cmds = ["BT", "/F1 11 Tf", "50 750 Td"]
    for i, ln in enumerate(lines):
        if i > 0:
            stream_cmds.append("0 -16 Td")
        stream_cmds.append(f"({ln}) Tj")
    stream_cmds.append("ET")
    stream_data = "\n".join(stream_cmds).encode("latin-1", errors="replace")

    objs = [
        b"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
        b"2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
        b"3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n",
        f"4 0 obj << /Length {len(stream_data)} >> stream\n".encode("ascii") + stream_data + b"\nendstream endobj\n",
        b"5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
    ]
    out = bytearray(b"%PDF-1.4\n")
    offsets = []
    for o in objs:
        offsets.append(len(out))
        out.extend(o)
    xref_pos = len(out)
    out.extend(f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode("ascii"))
    for off in offsets:
        out.extend(f"{off:010d} 00000 n \n".encode("ascii"))
    out.extend(f"trailer << /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii"))
    return bytes(out)


def test_document_intelligence_premium_gating_and_free_preserved():
    free_c = _login("doc_free@example.com", "Free User", tier="free")
    assert client.get("/api/documents", cookies=free_c).status_code == 403
    # Free Report Reader & Bill Check remain accessible
    assert client.post("/api/reports/read", cookies=free_c, json={"text": "Hemoglobin: 10.2 g/dL"}).status_code == 200
    assert client.post(
        "/api/bill-check",
        cookies=free_c,
        json={"treatment_id": "knee_replacement", "city": "indore", "hospital_type": "private", "quoted_total": 180000},
    ).status_code == 200


def test_document_validation_encryption_extraction_qa_compare_and_delete():
    c1 = _login("doc_p1@example.com", "Doc Patient 1", tier="premium")
    c2 = _login("doc_p2@example.com", "Doc Patient 2", tier="premium")
    # Clean up any prior test documents for idempotent repeated runs
    for existing in client.get("/api/documents", cookies=c1).json().get("documents", []):
        client.delete(f"/api/documents/{existing['id']}", cookies=c1)

    # 1. Signature validation rejects spoofed PDF & executable/script bytes
    bad_pdf = client.post(
        "/api/documents/upload",
        cookies=c1,
        files={"file": ("spoof.pdf", b"NOT A REAL PDF", "application/pdf")},
        data={"consent_granted": "true"},
    )
    assert bad_pdf.status_code == 422

    # 2. Upload synthetic lab report PDF #1
    pdf1 = _make_synthetic_pdf(
        "City Diagnostic Laboratory\nPatient Name: Ramesh Sharma\nDate: 10-12-2026\nHemoglobin: 10.4 g/dL\nWBC: 7200 /uL"
    )
    up1 = client.post(
        "/api/documents/upload",
        cookies=c1,
        files={"file": ("lab_dec10.pdf", pdf1, "application/pdf")},
        data={"title": "Lab Report Dec 10", "source_channel": "assistant", "consent_granted": "true"},
    )
    assert up1.status_code == 201
    res1 = up1.json()
    assert res1["duplicate"] is False
    doc1 = res1["document"]
    assert doc1["category"] == "lab_report"
    assert doc1["source_channel"] == "assistant"
    assert len(doc1["fields"]) >= 2
    assert all(f["page_number"] >= 1 for f in doc1["fields"])

    # Verify encryption at rest: stored file on disk does NOT contain plaintext
    with SessionLocal() as db:
        row = db.get(MedicalDocument, doc1["id"])
        assert row is not None
        enc_path = (DOCS_UPLOAD_ROOT / row.storage_key).resolve()
        assert enc_path.is_file()
        assert b"Ramesh Sharma" not in enc_path.read_bytes()

    # 3. Duplicate detection returns existing record without creating a second row
    dup = client.post(
        "/api/documents/upload",
        cookies=c1,
        files={"file": ("lab_dec10.pdf", pdf1, "application/pdf")},
        data={"consent_granted": "true"},
    )
    assert dup.status_code == 201
    assert dup.json()["duplicate"] is True
    assert dup.json()["document"]["id"] == doc1["id"]

    # 4. Signed temporary URL works; invalid token and cross-patient access are blocked
    signed_url = doc1["signed_file_url"]
    assert TestClient(app).get(signed_url).status_code == 200
    assert TestClient(app).get(f"/api/documents/{doc1['id']}/file?token=badtoken").status_code == 403
    assert client.get(f"/api/documents/{doc1['id']}", cookies=c2).status_code == 404

    # 5. Grounded Document Q&A cites page number
    qa = client.post(
        f"/api/documents/{doc1['id']}/ask",
        cookies=c1,
        json={"question": "What is the hemoglobin value?"},
    )
    assert qa.status_code == 200
    assert "10.4" in qa.json()["answer"]
    assert len(qa.json()["citations"]) >= 1

    # 6. Upload second lab report PDF & compare both
    pdf2 = _make_synthetic_pdf(
        "City Diagnostic Laboratory\nPatient Name: Ramesh Sharma\nDate: 20-12-2026\nHemoglobin: 11.8 g/dL\nWBC: 6800 /uL"
    )
    up2 = client.post(
        "/api/documents/upload",
        cookies=c1,
        files={"file": ("lab_dec20.pdf", pdf2, "application/pdf")},
        data={"title": "Lab Report Dec 20", "source_channel": "library", "consent_granted": "true"},
    )
    assert up2.status_code == 201
    doc2 = up2.json()["document"]

    comp = client.post(
        "/api/documents/compare",
        cookies=c1,
        json={"first_document_id": doc1["id"], "second_document_id": doc2["id"]},
    )
    assert comp.status_code == 200
    assert len(comp.json()["comparisons"]) >= 1

    # 7. Shared AI Coordinator can query & compare the user's Document Library
    agent_cmp = client.post(
        "/api/agent/message",
        cookies=c1,
        json={"surface": "patient", "message": "Compare my last two blood reports"},
    )
    assert agent_cmp.status_code == 201
    assert any(c["type"] == "document_compare" for c in agent_cmp.json()["messages"][-1]["cards"])

    # 8. Upload PNG image (exercises PIL + RapidOCR path)
    img = Image.new("RGB", (320, 120), color="white")
    draw = ImageDraw.Draw(img)
    draw.text((20, 30), "Hospital Bill Total: Rs 45000", fill="black")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    up_img = client.post(
        "/api/documents/upload",
        cookies=c1,
        files={"file": ("bill_scan.png", buf.getvalue(), "image/png")},
        data={"consent_granted": "true"},
    )
    assert up_img.status_code == 201
    assert up_img.json()["document"]["processing_status"] in ("COMPLETED", "NEEDS_VERIFICATION")

    # 9. Delete document removes DB row and encrypted file
    del_res = client.delete(f"/api/documents/{doc1['id']}", cookies=c1)
    assert del_res.status_code == 200
    assert client.get(f"/api/documents/{doc1['id']}", cookies=c1).status_code == 404
    assert not enc_path.exists()
