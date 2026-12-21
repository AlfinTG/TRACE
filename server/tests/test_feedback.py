"""Feedback tests."""
from __future__ import annotations

import hashlib

from conftest import DEMO_ADMIN


def test_feedback_stored_with_hash_and_model_version(client):
    import hashlib
    from conftest import DEMO_ADMIN
    r = client.post("/api/assistant/feedback", json={"reply_text": "hello reply", "rating": "down", "model_version": "triage-v2"})
    assert r.status_code == 201, r.text
    assert r.json()["ok"] is True
    assert client.post("/api/auth/login", json=DEMO_ADMIN).status_code == 200
    fb = client.get("/api/admin/feedback").json()
    expected = hashlib.sha256(b"hello reply").hexdigest()
    assert any(i["reply_text_hash"] == expected for i in fb["items"])
    assert any(i["model_version"] == "triage-v2" for i in fb["items"])


def test_feedback_requires_valid_rating(client):
    r = client.post("/api/assistant/feedback", json={"reply_text": "x", "rating": "maybe", "model_version": "v"})
    assert r.status_code == 422


def test_admin_feedback_counts(client):
    client.post("/api/assistant/feedback", json={"reply_text": "r1", "rating": "up", "model_version": "m1"})
    assert client.post("/api/auth/login", json=DEMO_ADMIN).status_code == 200
    fb = client.get("/api/admin/feedback").json()
    assert fb["up"] >= 1
    assert fb["count"] >= 1
    assert all("model_version" in i for i in fb["items"])
    assert all("reply_text_hash" in i for i in fb["items"])


def test_anonymous_feedback_allowed(client):
    c = client
    r = c.post("/api/assistant/feedback", json={"reply_text": "anon", "rating": "up", "model_version": "m"})
    assert r.status_code == 201
