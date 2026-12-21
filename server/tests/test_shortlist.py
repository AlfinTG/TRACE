"""API tests for the shared shortlist store."""
from __future__ import annotations

from fastapi.testclient import TestClient

from app.main import app


def test_shortlist_save_then_read(client):
    payload = {"treatment": {"name": "Knee replacement"}, "city": "Indore", "results": [{"rank": 1}]}
    saved = client.post("/api/shortlist", json=payload)
    assert saved.status_code == 201, saved.text
    token = saved.json()["token"]
    assert token
    assert saved.json()["url"] == f"/shortlist/{token}"

    # Anyone can read it back, including a fresh client with no session.
    reader = TestClient(app)
    try:
        read = reader.get(f"/api/shortlist/{token}")
        assert read.status_code == 200, read.text
        assert read.json()["data"] == payload
    finally:
        reader.close()

    missing = client.get("/api/shortlist/does-not-exist")
    assert missing.status_code == 404


def test_shortlist_feedback_and_admin_counts(client):
    # feedback stored with model version and reply text hash
    r = client.post("/api/assistant/feedback", json={"reply_text": "hello reply", "rating": "up", "model_version": "triage-v1"})
    assert r.status_code == 201, r.text
    assert r.json()["ok"] is True

    # admin sees counts
    from conftest import DEMO_ADMIN
    assert client.post("/api/auth/login", json=DEMO_ADMIN).status_code == 200
    fb = client.get("/api/admin/feedback")
    assert fb.status_code == 200
    assert fb.json()["up"] >= 1
    assert fb.json()["count"] >= 1
    assert all("reply_text_hash" in i for i in fb.json()["items"])
