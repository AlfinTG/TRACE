"""API tests: meta, auth, assistant, estimator, discovery, compare, Bill Check and reports."""
from __future__ import annotations

from conftest import DEMO_ADMIN, DEMO_PATIENT


# ---------------------------------------------------------------------------
# Health and meta
# ---------------------------------------------------------------------------

def test_health_and_model_card(client):
    h = client.get("/api/health")
    assert h.status_code == 200
    body = h.json()
    assert body["status"] == "ok"
    assert body["treatments"] == 15
    assert body["facilities"] >= 18

    card = client.get("/api/model-card").json()
    assert card["triage"]["rows"] >= 450
    assert card["cost"]["r2"] > 0.85
    assert card["data"]["anchors"]

    treatments = client.get("/api/treatments").json()
    assert len(treatments["treatments"]) == 15
    cities = [c["id"] for c in client.get("/api/cities").json()["cities"]]
    assert cities == ["indore", "bhopal"]

    stats = client.get("/api/stats").json()
    assert stats["facilities_indore"] >= 12
    assert stats["facilities_bhopal"] >= 6
    assert stats["specialties"] == 12

    sources = client.get("/api/sources").json()
    assert "synthetic" in sources["synthetic_data_disclosure"].lower()
    assert len(sources["sources"]) >= 2


# ---------------------------------------------------------------------------
# Auth
# ---------------------------------------------------------------------------

def test_register_login_logout_flow(client):
    assert client.get("/api/auth/me").status_code == 401

    r = client.post("/api/auth/register", json={"name": "Asha Verma", "email": "asha@test.demo", "password": "TraceAsha#2026"})
    assert r.status_code == 201
    user = r.json()["user"]
    assert user["role"] == "patient"
    assert "password" not in user and "password_hash" not in user

    me = client.get("/api/auth/me")
    assert me.status_code == 200
    assert me.json()["user"]["email"] == "asha@test.demo"

    dup = client.post("/api/auth/register", json={"name": "Asha Again", "email": "asha@test.demo", "password": "TraceAsha#2026"})
    assert dup.status_code == 409

    weak = client.post("/api/auth/register", json={"name": "Weak Pass", "email": "weak@test.demo", "password": "short"})
    assert weak.status_code == 422

    out = client.post("/api/auth/logout")
    assert out.status_code == 200
    assert client.get("/api/auth/me").status_code == 401

    bad = client.post("/api/auth/login", json={"email": "asha@test.demo", "password": "WrongPassword#1"})
    assert bad.status_code == 401
    good = client.post("/api/auth/login", json={"email": "asha@test.demo", "password": "TraceAsha#2026"})
    assert good.status_code == 200
    assert good.json()["user"]["name"] == "Asha Verma"


def test_demo_accounts_work(client):
    r = client.post("/api/auth/login", json=DEMO_PATIENT)
    assert r.status_code == 200
    assert r.json()["user"]["role"] == "patient"
    r = client.post("/api/auth/login", json=DEMO_ADMIN)
    assert r.status_code == 200
    assert r.json()["user"]["role"] == "admin"


# ---------------------------------------------------------------------------
# Assistant
# ---------------------------------------------------------------------------

def test_assistant_emergency_card_comes_first(client):
    r = client.post("/api/assistant/chat", json={"message": "I have severe chest pain and sweating", "lang": "en"})
    assert r.status_code == 200
    body = r.json()
    assert body["emergency"] is True
    assert body["emergency_message"]
    assert body["disclaimer"] and body["disclaimer_hi"]
    assert body["log_id"]


def test_assistant_knee_pain_english_and_hindi(client):
    en = client.post("/api/assistant/chat", json={"message": "knee pain", "lang": "en"}).json()
    assert en["emergency"] is False
    assert en["specialty"] == "orthopedics"
    assert en["confidence"] > 0.5
    assert len(en["alternates"]) == 2
    assert en["reason"] and en["reason_hi"]
    assert en["suggested_links"]["hospitals"].startswith("/hospitals?specialty=orthopedics")
    assert "not a diagnosis" in en["disclaimer"].lower()

    hi = client.post("/api/assistant/chat", json={"message": "मुझे घुटने में दर्द है", "lang": "hi"}).json()
    assert hi["emergency"] is False
    assert hi["specialty"] == "orthopedics"
    assert hi["specialty_hi"] == "हड्डी रोग विभाग"

    low = client.post("/api/assistant/chat", json={"message": "zzzz qqqq", "lang": "en"}).json()
    assert low["specialty"] == "general_medicine"


# ---------------------------------------------------------------------------
# Estimator
# ---------------------------------------------------------------------------

def test_estimate_endpoint_range_and_validation(client):
    r = client.post("/api/estimate", json={"treatment_id": "knee_replacement", "city": "indore", "hospital_type": "private", "room_class": "semi_private"})
    assert r.status_code == 200
    body = r.json()
    assert 0 < body["low"] < body["mid"] < body["high"]
    assert body["confidence"] in {"high", "medium", "low"}
    assert sum(i["mid"] for i in body["items"]) == body["mid"]
    assert body["source_note"] and body["disclaimer"]

    bad = client.post("/api/estimate", json={"treatment_id": "not_a_treatment", "city": "indore", "hospital_type": "private", "room_class": "general"})
    assert bad.status_code == 422
    bad_city = client.post("/api/estimate", json={"treatment_id": "xray", "city": "delhi", "hospital_type": "private", "room_class": "general"})
    assert bad_city.status_code == 422

    coerced = client.post("/api/estimate", json={"treatment_id": "blood_count", "city": "bhopal", "hospital_type": "government", "room_class": "icu"}).json()
    assert coerced["room_class"] == "general"
    assert coerced["room_class_coerced"] is True


# ---------------------------------------------------------------------------
# Hospital discovery
# ---------------------------------------------------------------------------

def test_hospital_list_and_filters(client):
    indore = client.get("/api/hospitals", params={"city": "Indore"}).json()
    bhopal = client.get("/api/hospitals", params={"city": "Bhopal"}).json()
    assert indore["count"] >= 12
    assert bhopal["count"] >= 6
    assert all(item["city"] == "Indore" for item in indore["items"])

    ortho = client.get("/api/hospitals", params={"city": "Indore", "specialty": "orthopedics"}).json()
    assert ortho["count"] >= 1
    assert all("orthopedics" in item["specialties"] for item in ortho["items"])

    emergency = client.get("/api/hospitals", params={"emergency": "true"}).json()
    assert emergency["count"] >= 1
    assert all(item["emergency"] for item in emergency["items"])

    near = client.get("/api/hospitals", params={"city": "Indore", "area": "indore-vijay-nagar", "max_distance_km": 6}).json()
    assert near["count"] >= 1
    assert all(item["distance_km"] <= 6 for item in near["items"])
    distances = [item["distance_km"] for item in near["items"]]
    assert distances == sorted(distances)

    priced = client.get("/api/hospitals", params={"city": "Indore", "treatment_id": "knee_replacement", "max_cost": 150000}).json()
    assert all(item["sample_price"] <= 150000 for item in priced["items"])
    assert "sample" in priced["price_note"].lower()


def test_hospital_detail_has_sample_prices_and_doctors(client):
    items = client.get("/api/hospitals", params={"city": "Indore"}).json()["items"]
    detail = client.get(f"/api/hospitals/{items[0]['id']}")
    assert detail.status_code == 200
    body = detail.json()
    fac = body["facility"]
    assert fac["name"] and fac["address"] and fac["specialties"]
    assert len(fac["prices"]) == 15
    assert fac["doctors"]
    assert "sample" in body["sample_note"].lower()
    assert client.get("/api/hospitals/999999").status_code == 404


# ---------------------------------------------------------------------------
# Compare
# ---------------------------------------------------------------------------

def _indore_ids(client) -> list[int]:
    items = client.get("/api/hospitals", params={"city": "Indore"}).json()["items"]
    return [i["id"] for i in items[:4]]


def test_compare_rankings_follow_priority_and_explain_why(client):
    ids = _indore_ids(client)
    low = client.post("/api/compare", json={"treatment_id": "knee_replacement", "hospital_ids": ids[:3], "priority": "lowest_cost", "city": "indore", "room_class": "semi_private"})
    assert low.status_code == 200
    body = low.json()
    assert len(body["results"]) == 3
    assert abs(sum(body["weights"].values()) - 1.0) < 1e-9
    mids = [r["estimate"]["mid"] for r in body["results"]]
    assert mids == sorted(mids)
    scores = [r["score"] for r in body["results"]]
    assert len(scores) == len(body["results"])
    first = body["results"][0]
    assert first["rank"] == 1
    assert first["estimate"]["mid"] == min(mids)
    assert first["why_en"] and first["why_hi"]
    assert any("Lowest estimated total" in w for w in first["why_en"])
    assert "cost" in body["weights_note"]

    near = client.post("/api/compare", json={"treatment_id": "knee_replacement", "hospital_ids": ids[:3], "priority": "nearest", "city": "indore", "room_class": "semi_private", "area_id": "indore-vijay-nagar"}).json()
    distances = [r["distance_km"] for r in near["results"]]
    assert distances == sorted(distances)
    assert near["weights"]["distance"] > near["weights"]["cost"]

    match = client.post("/api/compare", json={"treatment_id": "knee_replacement", "hospital_ids": ids[:2], "priority": "best_match", "city": "indore", "room_class": "semi_private"}).json()
    assert match["priority"] == "best_match"
    assert match["results"][0]["specialty_match"] is True


def test_compare_validation(client):
    ids = _indore_ids(client)
    assert client.post("/api/compare", json={"treatment_id": "knee_replacement", "hospital_ids": [ids[0]], "priority": "lowest_cost"}).status_code == 422
    assert client.post("/api/compare", json={"treatment_id": "knee_replacement", "hospital_ids": ids[:4], "priority": "lowest_cost"}).status_code == 422
    assert client.post("/api/compare", json={"treatment_id": "knee_replacement", "hospital_ids": ids[:2], "priority": "cheapest"}).status_code == 422
    assert client.post("/api/compare", json={"treatment_id": "knee_replacement", "hospital_ids": [ids[0], 999999], "priority": "lowest_cost"}).status_code == 404


# ---------------------------------------------------------------------------
# Bill Check
# ---------------------------------------------------------------------------

def test_bill_check_endpoint_verdicts(client):
    inflated = client.post("/api/bill-check", json={"treatment_id": "knee_replacement", "city": "indore", "hospital_type": "private", "quoted_total": 420000})
    assert inflated.status_code == 200
    body = inflated.json()
    assert body["verdict"] == "very_high"
    assert body["flags"]
    assert body["summary"] and body["summary_hi"] and body["disclaimer"]

    mid = client.post("/api/estimate", json={"treatment_id": "cataract_surgery", "city": "indore", "hospital_type": "trust", "room_class": "semi_private"}).json()["mid"]
    fair = client.post("/api/bill-check", json={"treatment_id": "cataract_surgery", "city": "indore", "hospital_type": "trust", "quoted_total": mid}).json()
    assert fair["verdict"] == "fair"

    bad = client.post("/api/bill-check", json={"treatment_id": "cataract_surgery", "city": "indore", "hospital_type": "trust", "quoted_total": 0})
    assert bad.status_code == 422


# ---------------------------------------------------------------------------
# Report reader
# ---------------------------------------------------------------------------

def test_report_samples_and_summarize(client):
    samples = client.get("/api/reports/samples").json()["samples"]
    assert len(samples) == 3
    for sample in samples:
        r = client.post("/api/reports/summarize", json={"text": sample["text"]})
        assert r.status_code == 200
        body = r.json()
        assert body["values"] and body["summary"] and body["summary_hi"] and body["disclaimer"]
        assert all("explanation_hi" in v for v in body["values"])

    junk = client.post("/api/reports/summarize", json={"text": "just some words"})
    assert junk.status_code == 422
