"""TRACE AI package: trained triage and cost models plus Bill Check and report reader.

Public interface (called by the backend):
    predict_specialty(message, lang=None)
    estimate_cost(treatment_id, city, hospital_type, room_class)
    bill_check(treatment_id, city, hospital_type, quoted_total, lines=None)
    summarize_report(text)
    SAMPLE_REPORTS
    model_card()
"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

from . import cost_model, triage_model
from .billcheck import bill_check
from .cost_model import estimate_cost
from .report_reader import SAMPLE_REPORTS, summarize_report
from .specialties import DISCLAIMER_EN, DISCLAIMER_HI, SPECIALTIES, SPECIALTY_KEYS, RED_FLAGS

DATA_DIR = Path(__file__).resolve().parents[2] / "data"

TREATMENT_IDS = [
    "general_consultation",
    "blood_count",
    "mri_knee",
    "ct_scan",
    "xray",
    "cataract_surgery",
    "normal_delivery",
    "c_section",
    "angioplasty",
    "knee_replacement",
    "gallbladder_removal",
    "dialysis_session",
    "fever_workup",
    "diabetes_annual",
    "appendectomy",
]
CITIES = ["Indore", "Bhopal"]
HOSPITAL_TYPES = ["government", "trust", "private"]
ROOM_CLASSES = ["general", "semi_private", "private", "icu"]
PRIORITIES = ["lowest_cost", "nearest", "best_match"]
LAST_UPDATED = "20 December 2026"


def predict_specialty(message: str, lang: str | None = None) -> dict:
    """Trained specialty suggestion with safety rules first. Never a diagnosis."""
    return triage_model.predict(message, lang=lang)


def model_card() -> dict:
    """Return real metrics saved by the last training run."""
    card = triage_model.metrics()
    cmet = cost_model.metrics()
    sources = json.loads((DATA_DIR / "sources.json").read_text(encoding="utf-8"))
    anchors = [
        {
            "id": src["id"],
            "title": src["title"],
            "publisher": src["publisher"],
            "year": src["year"],
            "url": src["url"],
            "used_for": src["used_for"],
        }
        for src in sources["sources"]
    ]
    return {
        "triage": {
            "model": card["model"],
            "rows": card["rows"],
            "train_rows": card["train_rows"],
            "test_rows": card["test_rows"],
            "test_accuracy": card["test_accuracy"],
            "macro_f1": card["macro_f1"],
            "classes": card["classes"],
            "class_names": card.get("class_names"),
            "class_names_hi": card.get("class_names_hi"),
            "per_class": card.get("per_class"),
            "confusion_matrix": card.get("confusion_matrix"),
            "sample_cases": card["sample_cases"],
            "low_confidence_threshold": card.get("low_confidence_threshold"),
            "safety_rule_count": len(RED_FLAGS),
            "safety_note": card.get("safety_note"),
            "languages": card.get("languages"),
            "trained_at": card.get("trained_at"),
        },
        "cost": {
            "model": cmet["model"],
            "rows": cmet["rows"],
            "train_rows": cmet["train_rows"],
            "test_rows": cmet["test_rows"],
            "mae": cmet["mae"],
            "rmse": cmet["rmse"],
            "r2": cmet["r2"],
            "mape_percent": cmet["mape_percent"],
            "group_cv_mae": cmet.get("group_cv_mae"),
            "group_cv_rmse": cmet.get("group_cv_rmse"),
            "group_cv_r2": cmet.get("group_cv_r2"),
            "group_cv_mape_percent": cmet.get("group_cv_mape_percent"),
            "held_out": cmet.get("held_out"),
            "features": cmet["features"],
            "range_low_q": cmet["range_low_q"],
            "range_high_q": cmet["range_high_q"],
            "range_method": cmet["range_method"],
            "per_treatment_mae": cmet.get("per_treatment_mae"),
            "test_data_note": cmet.get("test_data_note"),
            "trained_at": cmet.get("trained_at"),
        },
        "data": {
            "note": "All prices and reports are synthetic sample data anchored to public Indian rate schemes. Estimates are indicative, not hospital quotes.",
            "dataset_hash": hashlib.sha256((DATA_DIR / "treatments.json").read_bytes()).hexdigest(),
            "disclosure": sources["synthetic_data_disclosure"],
            "anchors": anchors,
            "city_factors": sources["city_factors"],
            "hospital_type_factors": sources["hospital_type_factors"],
            "room_class_factors": sources["room_class_factors"],
            "adjustment_note": sources["adjustment_note"],
            "last_updated": LAST_UPDATED,
        },
        "treatments": [
            {
                "id": t["slug"],
                "name": t["name"],
                "name_hi": t["name_hi"],
                "category": t["category"],
                "specialty": t["specialty"],
                "anchor_short": t["anchor_short"],
                "icu_allowed": bool(t.get("icu_allowed")),
            }
            for t in cost_model.load_treatments()
        ],
        "disclaimer": DISCLAIMER_EN,
        "disclaimer_hi": DISCLAIMER_HI,
    }


__all__ = [
    "predict_specialty",
    "estimate_cost",
    "bill_check",
    "summarize_report",
    "SAMPLE_REPORTS",
    "model_card",
    "TREATMENT_IDS",
    "CITIES",
    "HOSPITAL_TYPES",
    "ROOM_CLASSES",
    "PRIORITIES",
    "SPECIALTY_KEYS",
    "SPECIALTIES",
    "DISCLAIMER_EN",
    "DISCLAIMER_HI",
]