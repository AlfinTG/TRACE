"""Tests for TRACE AI/ML modules (triage, safety rules, cost estimation, bill check, report reader)."""
from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest

SERVER_DIR = Path(__file__).resolve().parents[1]


def _load_module(name: str, rel_path: str):
    path = SERVER_DIR / rel_path
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    assert spec and spec.loader
    spec.loader.exec_module(mod)
    return mod


# ---------------------------------------------------------------------------
# Report reader (pure Python)
# ---------------------------------------------------------------------------

def test_report_reader_sample_reports():
    rr = _load_module("report_reader", "ai/report_reader.py")
    assert len(rr.SAMPLE_REPORTS) == 3
    for sample in rr.SAMPLE_REPORTS:
        result = rr.summarize_report(sample["text"])
        assert result["total_count"] > 0
        assert len(result["values"]) == result["total_count"]
        assert result["disclaimer"]


def test_report_reader_fmt_and_errors():
    rr = _load_module("report_reader", "ai/report_reader.py")
    assert rr._fmt(13.0) == "13"
    assert rr._fmt(150000.0) == "150,000"
    assert rr._fmt(14.6) == "14.6"
    with pytest.raises(ValueError):
        rr.summarize_report("")
    with pytest.raises(ValueError):
        rr.summarize_report("Just some random text without numbers")


def test_report_reader_multi_analyte_and_critical():
    rr = _load_module("report_reader", "ai/report_reader.py")
    single_line = rr.summarize_report("Hemoglobin 6.2 g/dL, WBC 14500 /uL, Vitamin D 25-OH 16 ng/mL")
    assert single_line["total_count"] == 3
    assert single_line["critical_count"] == 1
    hb = next(v for v in single_line["values"] if v["id"] == "haemoglobin")
    vit_d = next(v for v in single_line["values"] if v["id"] == "vitamin_d")
    assert hb["critical"] is True
    assert vit_d["value"] == 16
    assert "Urgent:" in single_line["summary"]


# ---------------------------------------------------------------------------
# Red-flag safety & negation (pure Python)
# ---------------------------------------------------------------------------

def test_red_flags_positive_and_negation():
    sp = _load_module("specialties", "ai/specialties.py")
    flag = sp.match_red_flag("I have severe chest pain")
    assert flag is not None
    assert flag["title_hi"]
    assert sp.match_red_flag("सीने में तेज़ दर्द हो रहा है") is not None
    assert sp.match_red_flag("cannot breathe properly") is not None
    assert sp.match_red_flag("seene me dard ho raha hai") is not None
    assert sp.match_red_flag("saans nahi aa rahi hai") is not None
    assert sp.match_red_flag("behosh ho gaya hai") is not None

    # Negated phrases must not trigger emergency cards
    assert sp.match_red_flag("I have no chest pain") is None
    assert sp.match_red_flag("सीने में जलन नहीं है") is None
    assert sp.match_red_flag("सीने में दर्द नहीं है") is None
    assert sp.match_red_flag("chest pain nahi hai") is None
    assert sp.match_red_flag("seene me dard nahi hai") is None


def test_keyword_hit_word_boundaries():
    sp = _load_module("specialties", "ai/specialties.py")
    assert sp._keyword_hit("ear", "heart pain") is False
    assert sp._keyword_hit("ear", "ear pain") is True


# ---------------------------------------------------------------------------
# Triage, Cost, and Bill Check (requires scikit-learn / numpy / pandas)
# ---------------------------------------------------------------------------

def test_triage_keyword_signal_and_predict():
    pytest.importorskip("sklearn")
    import sys

    if str(SERVER_DIR) not in sys.path:
        sys.path.insert(0, str(SERVER_DIR))
    from ai import predict_specialty, specialties, triage_model

    sig = triage_model._keyword_signal("heart pain")
    ent_idx = specialties.SPECIALTY_KEYS.index("ent")
    cardio_idx = specialties.SPECIALTY_KEYS.index("cardiology")
    assert sig[ent_idx] == 0.0
    assert sig[cardio_idx] >= 1.0

    emergency = predict_specialty("I have chest pain")
    assert emergency["emergency"] is True
    assert emergency["specialty"] is None

    negated = predict_specialty("no chest pain, just mild knee ache")
    assert negated["emergency"] is False

    empty_res = predict_specialty("12345")
    assert empty_res["specialty"] == "general_medicine"
    assert empty_res["low_confidence"] is True
    assert empty_res["confidence"] == 0.0


def test_cost_model_adjustments_and_bill_check():
    pytest.importorskip("sklearn")
    pytest.importorskip("pandas")
    import sys

    if str(SERVER_DIR) not in sys.path:
        sys.path.insert(0, str(SERVER_DIR))
    from ai import bill_check, estimate_cost

    est = estimate_cost("mri_knee", "Indore", "private", "private")
    assert est["low"] <= est["mid"] <= est["high"]
    assert est["adjustments"]["room_class"] == 1.60

    # Combined diagnostics lines exceeding benchmark should be flagged
    res = bill_check(
        "cataract_surgery",
        "Indore",
        "private",
        25000,
        lines=[
            "Blood test Rs 1500/-",
            "Eye scan 1500 (pre-op)",
            "Surgery 14500",
        ],
    )
    assert any("combined 2 lines" in f["label"] for f in res["flags"])


# ---------------------------------------------------------------------------
# Phase 4 AI workstream additions
# ---------------------------------------------------------------------------

def test_phase4_assistant_danger_phrase_red_flags_and_call_108():
    pytest.importorskip("sklearn")
    import sys
    if str(SERVER_DIR) not in sys.path:
        sys.path.insert(0, str(SERVER_DIR))
    from ai import predict_specialty
    r = predict_specialty("I have heavy chest pain and sweating")
    assert r["emergency"] is True
    assert "Call 108" in r["emergency_message"]
    assert isinstance(r.get("red_flags"), list) and len(r["red_flags"]) >= 1
    assert r["red_flags"][0].get("id") and r["red_flags"][0].get("title")
    assert isinstance(r.get("sources"), list) and len(r["sources"]) >= 1


def test_phase4_assistant_normal_phrase_no_red_flags_with_sources():
    pytest.importorskip("sklearn")
    import sys
    if str(SERVER_DIR) not in sys.path:
        sys.path.insert(0, str(SERVER_DIR))
    from ai import predict_specialty
    r = predict_specialty("my knee hurts when I climb stairs")
    assert r["emergency"] is False
    assert r.get("red_flags") == []
    assert isinstance(r.get("sources"), list) and len(r["sources"]) >= 1


def test_phase4_cost_band_order_low_mid_high():
    pytest.importorskip("pandas")
    import sys
    if str(SERVER_DIR) not in sys.path:
        sys.path.insert(0, str(SERVER_DIR))
    from ai import estimate_cost
    r = estimate_cost("knee_replacement", "indore", "private", "semi_private")
    assert 0 < r["low"] < r["mid"] < r["high"]


def test_phase4_cost_groups_sum_to_mid_within_one_percent():
    pytest.importorskip("pandas")
    import sys
    if str(SERVER_DIR) not in sys.path:
        sys.path.insert(0, str(SERVER_DIR))
    from ai import estimate_cost
    r = estimate_cost("knee_replacement", "indore", "private", "semi_private")
    groups = r.get("groups")
    assert isinstance(groups, list) and len(groups) >= 3
    total = sum(g["amount"] for g in groups)
    assert abs(total - r["mid"]) / r["mid"] < 0.01


def test_phase4_model_card_dataset_hash_and_held_out_metrics():
    pytest.importorskip("sklearn")
    import sys
    if str(SERVER_DIR) not in sys.path:
        sys.path.insert(0, str(SERVER_DIR))
    from ai import model_card
    card = model_card()
    c = card["cost"]
    assert card["data"].get("dataset_hash")
    assert c.get("held_out") is True
    assert c.get("group_cv_mae") is not None
    assert c.get("group_cv_rmse") is not None
    assert c.get("group_cv_r2") is not None
    assert c.get("group_cv_mape_percent") is not None
