"""Model card metrics tests."""
from __future__ import annotations


def test_model_card_endpoint_returns_metrics(client):
    r = client.get("/api/model-card")
    assert r.status_code == 200
    body = r.json()
    assert "triage" in body
    assert "cost" in body
    assert body["triage"]["test_accuracy"] > 0.6
    assert body["cost"]["r2"] > 0.8


def test_model_card_works_without_artifacts(client):
    # metrics read from committed JSON; endpoint still responds
    r = client.get("/api/model-card")
    assert r.status_code == 200
    assert r.json()["cost"]["mae"] > 0
