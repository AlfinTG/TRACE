"""Trained symptom triage model: TF-IDF features plus logistic regression."""
from __future__ import annotations

import csv
import json
import re
from datetime import datetime, timezone
from pathlib import Path

from .specialties import (
    DISCLAIMER_EN,
    DISCLAIMER_HI,
    SPECIALTIES,
    SPECIALTY_KEYS,
    _keyword_hit,
    detect_language,
    match_red_flag,
    normalize,
)

DATA_DIR = Path(__file__).resolve().parents[2] / "data"
ARTIFACTS_DIR = Path(__file__).resolve().parent / "artifacts"
METRICS_DIR = Path(__file__).resolve().parent / "metrics"
LOW_CONFIDENCE = 0.32
MODEL_NAME = "TF-IDF (word 1 to 2 grams + character 2 to 4 grams) plus 12 specialty signal counts, with Logistic Regression"

_PIPELINE = None
_METRICS: dict | None = None


def _load_rows() -> list[tuple[str, str]]:
    path = DATA_DIR / "symptoms.csv"
    with path.open(encoding="utf-8", newline="") as fh:
        rows = [(row["text"].strip(), row["specialty"].strip()) for row in csv.DictReader(fh)]
    rows = [(t, s) for t, s in rows if t and s in SPECIALTIES]
    return rows


def _keyword_signal(text: str) -> list[float]:
    norm = normalize(text)
    return [float(sum(1 for kw in SPECIALTIES[key]["keywords"] if _keyword_hit(kw, norm))) for key in SPECIALTY_KEYS]


try:  # sklearn is a hard dependency; the guard keeps static tools quiet.
    from sklearn.base import BaseEstimator, TransformerMixin

    class SpecialtySignals(BaseEstimator, TransformerMixin):
        """Counts how many hand-written specialty words appear in the message. No label data is used."""

        def fit(self, X, y=None):
            return self

        def transform(self, X):
            return [_keyword_signal(text) for text in X]
except Exception:  # pragma: no cover
    SpecialtySignals = None  # type: ignore[assignment]


def build_pipeline():
    from sklearn.feature_extraction.text import TfidfVectorizer
    from sklearn.linear_model import LogisticRegression
    from sklearn.pipeline import FeatureUnion, Pipeline

    features = FeatureUnion(
        [
            ("word", TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True, min_df=1)),
            ("char", TfidfVectorizer(analyzer="char_wb", ngram_range=(2, 4), sublinear_tf=True, min_df=1)),
            ("signals", SpecialtySignals()),
        ]
    )
    return Pipeline([("features", features), ("clf", LogisticRegression(C=4.0, max_iter=4000, class_weight="balanced"))])


def train() -> dict:
    """Train on the curated CSV and save the model plus real test metrics."""
    import joblib
    import numpy as np
    from sklearn.metrics import accuracy_score, classification_report, confusion_matrix, f1_score
    from sklearn.model_selection import StratifiedKFold, cross_validate, train_test_split

    rows = _load_rows()
    texts = [r[0] for r in rows]
    labels = [r[1] for r in rows]
    x_train, x_test, y_train, y_test = train_test_split(texts, labels, test_size=0.2, random_state=42, stratify=labels)

    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    cv_scores = cross_validate(build_pipeline(), texts, labels, cv=cv, scoring=("accuracy", "f1_macro"))

    pipeline = build_pipeline()
    pipeline.fit(x_train, y_train)
    preds = pipeline.predict(x_test)

    labels_order = SPECIALTY_KEYS
    matrix = confusion_matrix(y_test, preds, labels=labels_order)
    report = classification_report(y_test, preds, output_dict=True, zero_division=0, labels=labels_order)
    per_class = {
        key: {
            "precision": round(float(report[key]["precision"]), 4),
            "recall": round(float(report[key]["recall"]), 4),
            "f1": round(float(report[key]["f1-score"]), 4),
            "support": int(report[key]["support"]),
        }
        for key in labels_order
        if key in report
    }

    # Five real held-out cases, one from five different specialties.
    proba = pipeline.predict_proba(x_test)
    classes = list(pipeline.classes_)
    sample_cases = []
    wanted = ["orthopedics", "cardiology", "pediatrics", "dermatology", "psychiatry"]
    for label in wanted:
        for i, (text, true_label) in enumerate(zip(x_test, y_test)):
            if true_label != label:
                continue
            predicted = preds[i]
            confidence = float(proba[i][classes.index(predicted)])
            sample_cases.append(
                {
                    "input": text,
                    "expected_specialty": true_label,
                    "predicted_specialty": predicted,
                    "confidence": round(confidence, 4),
                    "correct": bool(predicted == true_label),
                    "note": "Model prediction without safety-rule override. At run time, red-flag messages show the emergency card first.",
                }
            )
            break

    metrics = {
        "model": MODEL_NAME,
        "rows": len(rows),
        "train_rows": len(x_train),
        "test_rows": len(x_test),
        "classes": labels_order,
        "class_names": {k: SPECIALTIES[k]["name"] for k in labels_order},
        "class_names_hi": {k: SPECIALTIES[k]["name_hi"] for k in labels_order},
        "test_accuracy": round(float(accuracy_score(y_test, preds)), 4),
        "macro_f1": round(float(f1_score(y_test, preds, average="macro", labels=labels_order, zero_division=0)), 4),
        "cv_accuracy_mean": round(float(np.mean(cv_scores["test_accuracy"])), 4),
        "cv_accuracy_std": round(float(np.std(cv_scores["test_accuracy"])), 4),
        "cv_macro_f1_mean": round(float(np.mean(cv_scores["test_f1_macro"])), 4),
        "per_class": per_class,
        "confusion_matrix": matrix.tolist(),
        "sample_cases": sample_cases,
        "low_confidence_threshold": LOW_CONFIDENCE,
        "safety_note": "Red-flag rules run before the model. The model only suggests a specialty to talk to. It never names a disease. The 12 signal counts use the same hand-written specialty words that the reason line uses.",
        "trained_at": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
        "languages": ["English", "Hindi", "Hinglish"],
    }

    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    METRICS_DIR.mkdir(parents=True, exist_ok=True)
    joblib.dump(pipeline, ARTIFACTS_DIR / "triage_model.joblib")
    payload = json.dumps(metrics, ensure_ascii=False, indent=2)
    (ARTIFACTS_DIR / "triage_metrics.json").write_text(payload, encoding="utf-8")
    (METRICS_DIR / "triage_metrics.json").write_text(payload, encoding="utf-8")
    return metrics


def load():
    global _PIPELINE, _METRICS
    if _PIPELINE is None:
        from .train import ensure_trained

        ensure_trained()
        import joblib

        _PIPELINE = joblib.load(ARTIFACTS_DIR / "triage_model.joblib")
        metrics_path = (METRICS_DIR / "triage_metrics.json") if (METRICS_DIR / "triage_metrics.json").exists() else (ARTIFACTS_DIR / "triage_metrics.json")
        _METRICS = json.loads(metrics_path.read_text(encoding="utf-8"))
    return _PIPELINE, _METRICS


def metrics() -> dict:
    global _METRICS
    if _METRICS is None:
        committed = METRICS_DIR / "triage_metrics.json"
        if committed.exists():
            _METRICS = json.loads(committed.read_text(encoding="utf-8"))
        else:
            load()
    return _METRICS or {}


def _reason(specialty: str, text: str) -> tuple[str, str]:
    info = SPECIALTIES[specialty]
    hits: list[str] = []
    for kw in info["keywords"]:
        if kw in text and not any(kw in h for h in hits):
            hits.append(kw)
        if len(hits) == 2:
            break
    if hits:
        joined = " and ".join(f"'{h}'" for h in hits)
        joined_hi = " और ".join(f"'{h}'" for h in hits)
        return (
            f"Your words {joined} are closest to how {info['name'].lower()} problems are usually described.",
            f"आपके शब्द {joined_hi} {info['name_hi']} से जुड़ी समस्याओं के सबसे करीब हैं।",
        )
    return (
        f"Your description is closest to the {info['name'].lower()} examples the model learned from.",
        f"आपका विवरण मॉडल में सीखे गए {info['name_hi']} के उदाहरणों से सबसे करीब है।",
    )


def _entry(key: str, confidence: float) -> dict:
    return {
        "specialty": key,
        "specialty_hi": SPECIALTIES[key]["name_hi"],
        "name": SPECIALTIES[key]["name"],
        "confidence": round(float(confidence), 4),
    }


def predict(message: str, lang: str | None = None) -> dict:
    """Safety rules first, then the trained classifier. Never a diagnosis."""
    text = normalize(message)
    language = lang if lang in ("en", "hi") else detect_language(message or "")
    base = {
        "query": (message or "").strip(),
        "language": language,
        "disclaimer": DISCLAIMER_EN,
        "disclaimer_hi": DISCLAIMER_HI,
        "emergency_message_hi": None,
        "red_flag": None,
        "red_flags": [],
        "sources": [],
        "low_confidence": False,
        "alternates": [],
        "reason": "",
        "reason_hi": "",
    }

    flag = match_red_flag(message or "")
    if flag is not None:
        base.update(
            {
                "emergency": True,
                "emergency_message": flag["message"],
                "emergency_message_hi": flag["message_hi"],
                "red_flag": {
                    "id": flag["id"],
                    "title": flag["title"],
                    "title_hi": flag.get("title_hi"),
                    "matched": flag["matched_keyword"],
                },
                "red_flags": [
                    {
                        "id": flag["id"],
                        "title": flag["title"],
                        "title_hi": flag.get("title_hi"),
                        "matched": flag["matched_keyword"],
                    }
                ],
                "sources": ["red-flag safety rules", "symptom dataset version 1"],
                "specialty": None,
                "specialty_hi": None,
                "confidence": 1.0,
                "reason": "Safety rule matched before the model ran.",
                "reason_hi": "मॉडल चलने से पहले सुरक्षा नियम लागू हुआ।",
            }
        )
        return base

    if not re.search(r"[a-z\u0900-\u097f]{2,}", text):
        base.update(
            {
                "emergency": False,
                "emergency_message": None,
                "specialty": "general_medicine",
                "specialty_hi": SPECIALTIES["general_medicine"]["name_hi"],
                "confidence": 0.0,
                "alternates": [],
                "reason": "Please describe your symptoms in words so TRACE can suggest a specialty.",
                "reason_hi": "कृपया अपने लक्षण शब्दों में लिखें ताकि TRACE सही विभाग सुझा सके।",
                "low_confidence": True,
                "red_flags": [],
                "sources": ["symptom triage model", "specialty keyword rules"],
            }
        )
        return base

    pipeline, _ = load()
    classes = list(pipeline.classes_)
    proba = pipeline.predict_proba([text])[0]
    order = sorted(range(len(classes)), key=lambda i: proba[i], reverse=True)
    top_idx = order[0]
    top_key = classes[top_idx]
    low_confidence = float(proba[top_idx]) < LOW_CONFIDENCE
    if low_confidence:
        top_key = "general_medicine"
        top_conf = float(proba[classes.index("general_medicine")])
        alt_keys = [classes[i] for i in order if classes[i] != "general_medicine"][:2]
    else:
        top_conf = float(proba[top_idx])
        alt_keys = [classes[i] for i in order[1:3]]

    reason_en, reason_hi = _reason(top_key, text)
    if low_confidence:
        reason_en = "Your words do not clearly match one specialty, so general medicine is the safest first stop. " + reason_en
        reason_hi = "आपके शब्द किसी एक विभाग से साफ़ मेल नहीं खाते, इसलिए सामान्य चिकित्सा सबसे सुरक्षित शुरुआत है। " + reason_hi

    base.update(
        {
            "emergency": False,
            "emergency_message": None,
            "specialty": top_key,
            "specialty_hi": SPECIALTIES[top_key]["name_hi"],
            "confidence": round(top_conf, 4),
            "alternates": [_entry(k, float(proba[classes.index(k)])) for k in alt_keys],
            "reason": reason_en,
            "reason_hi": reason_hi,
            "low_confidence": low_confidence,
            "red_flags": [],
            "sources": ["symptom triage model", "specialty keyword rules", "symptom dataset version 1"],
        }
    )
    return base
