"""Trained cost regressor on synthetic rows anchored to public Indian rate cards."""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

DATA_DIR = Path(__file__).resolve().parents[2] / "data"
ARTIFACTS_DIR = Path(__file__).resolve().parent / "artifacts"
METRICS_DIR = Path(__file__).resolve().parent / "metrics"

MODEL_NAME = "Random Forest Regressor (300 trees) on one-hot treatment, city, hospital type and room class"
FEATURES = ["treatment_id", "city", "hospital_type", "room_class"]
CITY_KEYS = {"indore": "Indore", "bhopal": "Bhopal"}
CITY_FACTORS = {"Indore": 1.00, "Bhopal": 0.96}
TYPE_FACTORS = {"government": 0.45, "trust": 0.72, "private": 1.00}
ROOM_FACTORS = {"general": 0.55, "semi_private": 1.00, "private": 1.60, "icu": 2.40}
HOSPITAL_LABELS = {"government": ("Government", "सरकारी"), "trust": ("Trust", "ट्रस्ट"), "private": ("Private", "प्राइवेट")}
ROOM_LABELS = {
    "general": ("General ward", "सामान्य वार्ड"),
    "semi_private": ("Semi-private room", "सेमी-प्राइवेट कमरा"),
    "private": ("Private room", "प्राइवेट कमरा"),
    "icu": ("ICU", "आईसीयू"),
}
ALL_ROOM_CLASSES = ["general", "semi_private", "private", "icu"]
ITEM_LABELS = {
    "consultation": ("Consultation", "परामर्श"),
    "diagnostics": ("Diagnostics and tests", "जांच और परीक्षण"),
    "procedure": ("Procedure or surgery", "प्रक्रिया या ऑपरेशन"),
    "room": ("Room charges", "कमरे का शुल्क"),
    "medicines": ("Medicines", "दवाइयाँ"),
    "follow_up": ("Follow-up", "फॉलो-अप"),
}
ITEM_ORDER = ["consultation", "diagnostics", "procedure", "room", "medicines", "follow_up"]
NOISE_SIGMA = 0.07

DISCLAIMER_EN = "Indicative synthetic sample estimate only. This is not a hospital quote or a bill."
DISCLAIMER_HI = "यह केवल एक संकेतात्मक नमूना अनुमान है। यह किसी अस्पताल का कोटेशन या बिल नहीं है।"
SOURCE_NOTE = (
    "Synthetic sample estimate anchored to PM-JAY Health Benefit Package 2022 and CGHS rate lists, "
    "then adjusted for city, hospital type and room class and learned by a machine learning model. Not a hospital quote."
)

_MODEL = None
_METRICS: dict | None = None
_TREATMENTS: list[dict] | None = None


def load_treatments() -> list[dict]:
    global _TREATMENTS
    if _TREATMENTS is None:
        data = json.loads((DATA_DIR / "treatments.json").read_text(encoding="utf-8"))
        _TREATMENTS = data["treatments"]
    return _TREATMENTS


def get_treatment(treatment_id: str) -> dict:
    for t in load_treatments():
        if t["slug"] == treatment_id:
            return t
    raise ValueError(f"Unknown treatment_id: {treatment_id}")


def normalize_city(city: str | None) -> str:
    key = (city or "indore").strip().lower()
    if key not in CITY_KEYS:
        raise ValueError(f"Unknown city: {city}. Use indore or bhopal.")
    return CITY_KEYS[key]


def resolve_room(treatment: dict, room_class: str | None) -> tuple[str, bool]:
    """ICU is offered only for surgical admissions. Other treatments use general ward."""
    rc = (room_class or "semi_private").strip().lower()
    if rc not in ROOM_FACTORS:
        raise ValueError(f"Unknown room_class: {room_class}. Use general, semi_private, private or icu.")
    if rc == "icu" and not treatment.get("icu_allowed", False):
        return "general", True
    return rc, False


def adjusted_components(t: dict, city: str, hospital_type: str, room_class: str) -> dict[str, float]:
    cf = CITY_FACTORS[city]
    tf = TYPE_FACTORS[hospital_type]
    rf = ROOM_FACTORS[room_class]
    base = t["items"]
    nights = t["nights"]
    out = {
        "consultation": base["consultation"] * cf * tf,
        "diagnostics": base["diagnostics"] * cf * tf,
        "procedure": base["procedure"] * cf * tf,
        "room": base["room_per_night"] * nights * cf * tf * rf,
        "medicines": base["medicines"] * cf * tf,
        "follow_up": base["follow_up"] * cf * tf,
    }
    return out


def synthetic_rows(seed: int = 42, reps: int = 10) -> list[dict]:
    """Build about 3,000 synthetic sample rows. Deterministic for a fixed seed."""
    rng = np.random.default_rng(seed)
    rows: list[dict] = []
    for t in load_treatments():
        allowed_rooms = ALL_ROOM_CLASSES if t.get("icu_allowed") else ["general", "semi_private", "private"]
        for city in ("Indore", "Bhopal"):
            for ht in ("government", "trust", "private"):
                for rc in allowed_rooms:
                    expected = sum(adjusted_components(t, city, ht, rc).values())
                    for _ in range(reps):
                        noise = float(rng.lognormal(mean=0.0, sigma=NOISE_SIGMA))
                        total = max(50, int(round(expected * noise / 10.0) * 10))
                        rows.append(
                            {
                                "treatment_id": t["slug"],
                                "city": city,
                                "hospital_type": ht,
                                "room_class": rc,
                                "total_cost": total,
                            }
                        )
    return rows


def train(seed: int = 42, reps: int = 10) -> dict:
    import csv

    import joblib
    from sklearn.compose import ColumnTransformer
    from sklearn.ensemble import RandomForestRegressor
    from sklearn.metrics import mean_absolute_error, r2_score
    from sklearn.model_selection import GroupShuffleSplit, train_test_split
    from sklearn.pipeline import Pipeline
    from sklearn.preprocessing import OneHotEncoder

    rows = synthetic_rows(seed=seed, reps=reps)
    csv_path = DATA_DIR / "cost_training.csv"
    with csv_path.open("w", encoding="utf-8", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=FEATURES + ["total_cost"], lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)

    import pandas as pd

    frame = pd.DataFrame(rows)
    groups = frame[FEATURES].astype(str).agg("|".join, axis=1)
    gss = GroupShuffleSplit(n_splits=1, test_size=0.2, random_state=seed)
    g_train_idx, g_test_idx = next(gss.split(frame, groups=groups))
    g_pipe = Pipeline(
        [
            ("onehot", ColumnTransformer([("cat", OneHotEncoder(handle_unknown="ignore", sparse_output=False), FEATURES)])),
            ("regressor", RandomForestRegressor(n_estimators=300, min_samples_leaf=2, random_state=seed, n_jobs=-1)),
        ]
    )
    g_pipe.fit(frame.iloc[g_train_idx][FEATURES], frame.iloc[g_train_idx]["total_cost"].to_numpy(dtype=float))
    g_preds = g_pipe.predict(frame.iloc[g_test_idx][FEATURES])
    g_actual = frame.iloc[g_test_idx]["total_cost"].to_numpy(dtype=float)
    group_cv_mae = float(mean_absolute_error(g_actual, g_preds))
    group_cv_rmse = float(np.sqrt(np.mean((g_actual - g_preds) ** 2)))
    group_cv_r2 = float(r2_score(g_actual, g_preds))
    group_cv_mape = float(np.mean(np.abs((g_actual - g_preds) / g_preds)) * 100)

    train_df, test_df = train_test_split(frame, test_size=0.2, random_state=seed)
    x_train, y_train = train_df[FEATURES], train_df["total_cost"].to_numpy(dtype=float)
    x_test, y_test = test_df[FEATURES], test_df["total_cost"].to_numpy(dtype=float)

    pipeline = Pipeline(
        [
            ("onehot", ColumnTransformer([("cat", OneHotEncoder(handle_unknown="ignore", sparse_output=False), FEATURES)])),
            ("regressor", RandomForestRegressor(n_estimators=300, min_samples_leaf=2, random_state=seed, n_jobs=-1)),
        ]
    )
    pipeline.fit(x_train, y_train)
    preds = pipeline.predict(x_test)

    rel = (y_test - preds) / preds
    q_low = float(np.quantile(rel, 0.10))
    q_high = float(np.quantile(rel, 0.90))
    mae = float(mean_absolute_error(y_test, preds))
    rmse = float(np.sqrt(np.mean((y_test - preds) ** 2)))
    r2 = float(r2_score(y_test, preds))
    mape = float(np.mean(np.abs(rel)) * 100)

    eval_df = test_df.copy()
    eval_df["actual"] = y_test
    eval_df["pred"] = preds
    per_treatment_mae = {}
    for slug, group in eval_df.groupby("treatment_id"):
        per_treatment_mae[slug] = round(float(np.mean(np.abs(group["actual"] - group["pred"]))), 1)

    metrics = {
        "model": MODEL_NAME,
        "rows": len(rows),
        "train_rows": len(x_train),
        "test_rows": len(x_test),
        "features": FEATURES,
        "mae": round(mae, 2),
        "rmse": round(rmse, 2),
        "r2": round(r2, 4),
        "mape_percent": round(mape, 2),
        "group_cv_mae": round(group_cv_mae, 2),
        "group_cv_rmse": round(group_cv_rmse, 2),
        "group_cv_r2": round(group_cv_r2, 4),
        "group_cv_mape_percent": round(group_cv_mape, 2),
        "range_low_q": round(q_low, 4),
        "range_high_q": round(q_high, 4),
        "range_method": "Low and high bounds apply the 10th and 90th percentile of the model's test error (actual minus predicted, divided by predicted) to the predicted total. This is an 80 percent error band on synthetic data, not a guarantee for real bills.",
        "held_out": True,
        "per_treatment_mae": per_treatment_mae,
        "seed": seed,
        "noise_sigma": NOISE_SIGMA,
        "trained_at": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
        "test_data_note": "Rows are generated by the seed script from public rate anchors with added random variation. Row-level split metrics reflect fit on seen feature combinations; group_cv_mae and group_cv_r2 hold out entire (treatment, city, hospital_type, room_class) combinations. Neither proves accuracy on real hospital bills.",
    }

    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    METRICS_DIR.mkdir(parents=True, exist_ok=True)
    joblib.dump(pipeline, ARTIFACTS_DIR / "cost_model.joblib")
    payload = json.dumps(metrics, ensure_ascii=False, indent=2)
    (ARTIFACTS_DIR / "cost_metrics.json").write_text(payload, encoding="utf-8")
    (METRICS_DIR / "cost_metrics.json").write_text(payload, encoding="utf-8")
    return metrics


def load():
    global _MODEL, _METRICS
    if _MODEL is None:
        from .train import ensure_trained

        ensure_trained()
        import joblib

        _MODEL = joblib.load(ARTIFACTS_DIR / "cost_model.joblib")
        metrics_path = (METRICS_DIR / "cost_metrics.json") if (METRICS_DIR / "cost_metrics.json").exists() else (ARTIFACTS_DIR / "cost_metrics.json")
        _METRICS = json.loads(metrics_path.read_text(encoding="utf-8"))
    return _MODEL, _METRICS


def metrics() -> dict:
    global _METRICS
    if _METRICS is None:
        committed = METRICS_DIR / "cost_metrics.json"
        if committed.exists():
            _METRICS = json.loads(committed.read_text(encoding="utf-8"))
        else:
            load()
    return _METRICS or {}


def _round10(value: float) -> int:
    return int(round(value / 10.0) * 10)


def _groups_from_items(items: list[dict], mid: int) -> list[dict]:
    group_map = {
        "hospital charges": ["room", "procedure"],
        "doctor fees": ["consultation", "follow_up"],
        "diagnostics": ["diagnostics"],
        "medicines and consumables": ["medicines"],
    }
    group_hi = {
        "hospital charges": "अस्पताल शुल्क",
        "doctor fees": "डॉक्टर फीस",
        "diagnostics": "जांच",
        "medicines and consumables": "दवाइयाँ और उपभोग्य",
    }
    item_by_key = {it["key"]: it for it in items}
    groups = []
    for name, keys in group_map.items():
        amount = sum(item_by_key[k]["mid"] for k in keys if k in item_by_key)
        if amount > 0:
            groups.append({"name": name, "name_hi": group_hi[name], "amount": amount})
    if groups:
        diff = mid - sum(g["amount"] for g in groups)
        largest = max(groups, key=lambda g: g["amount"])
        largest["amount"] += diff
    return groups


# ---------------------------------------------------------------------------
# Public estimate
# ---------------------------------------------------------------------------

def estimate_cost(treatment_id: str, city: str, hospital_type: str, room_class: str) -> dict:
    treatment = get_treatment(treatment_id)
    city_name = normalize_city(city)
    ht = (hospital_type or "private").strip().lower()
    if ht not in TYPE_FACTORS:
        raise ValueError(f"Unknown hospital_type: {hospital_type}. Use government, trust or private.")
    rc, coerced = resolve_room(treatment, room_class)

    model, met = load()
    import pandas as pd

    frame = pd.DataFrame([{"treatment_id": treatment_id, "city": city_name, "hospital_type": ht, "room_class": rc}])
    mid_raw = float(model.predict(frame)[0])
    mid = _round10(mid_raw)
    q_low = float(met["range_low_q"])
    q_high = float(met["range_high_q"])
    low = _round10(mid_raw * (1 + q_low))
    high = _round10(mid_raw * (1 + q_high))
    width_ratio = (high - low) / mid if mid else 0.0
    if width_ratio <= 0.24:
        confidence, confidence_hi, confidence_label_hi = "high", "उच्च", "tight range on synthetic test data"
    elif width_ratio <= 0.36:
        confidence, confidence_hi, confidence_label_hi = "medium", "मध्यम", "moderate range on synthetic test data"
    else:
        confidence, confidence_hi, confidence_label_hi = "low", "कम", "wide range on synthetic test data"

    adjusted = adjusted_components(treatment, city_name, ht, rc)
    total_expected = sum(adjusted.values())
    shares = {k: (v / total_expected if total_expected else 0.0) for k, v in adjusted.items()}

    non_zero = [k for k in ITEM_ORDER if treatment["items"].get("room_per_night" if k == "room" else k, 0) > 0]
    item_mids: dict[str, int] = {}
    for k in non_zero:
        item_mids[k] = _round10(mid_raw * shares[k])
    # Make the rounded line items add up to the predicted total exactly.
    if non_zero:
        diff = mid - sum(item_mids.values())
        largest = max(non_zero, key=lambda k: item_mids[k])
        item_mids[largest] += diff

    cf, tf, rf = CITY_FACTORS[city_name], TYPE_FACTORS[ht], ROOM_FACTORS[rc]
    items = []
    for k in non_zero:
        label, label_hi = ITEM_LABELS[k]
        amount = item_mids[k]
        if k == "room":
            per_night = _round10(mid_raw * shares[k] / max(treatment["nights"], 1))
            label = f"Room charges ({treatment['nights']} nights, about ₹{per_night:,} per night)"
            label_hi = f"कमरे का शुल्क ({treatment['nights']} रातें, लगभग ₹{per_night:,} प्रति रात)"
            source = (
                f"Sample room rate: {ROOM_LABELS[rc][0]} in {city_name}. City x{cf:.2f}, hospital x{tf:.2f}, "
                f"room class x{rf:.2f}. Adjusted by the ML model."
            )
        elif k in ("consultation", "diagnostics", "procedure"):
            source = (
                f"Rate card anchor: {treatment['anchor_short']}. City x{cf:.2f}, hospital x{tf:.2f}. "
                "Adjusted by the ML model."
            )
        else:
            source = (
                f"Sample quote share for {treatment['name']} in {city_name} ({ht}). City x{cf:.2f}, "
                f"hospital x{tf:.2f}. Adjusted by the ML model."
            )
        items.append(
            {
                "key": k,
                "label": label,
                "label_hi": label_hi,
                "mid": amount,
                "low": _round10(amount * (1 + q_low)),
                "high": _round10(amount * (1 + q_high)),
                "source": source,
                "share_percent": round(shares[k] * 100, 1),
            }
        )

    return {
        "treatment_id": treatment_id,
        "treatment_name": treatment["name"],
        "treatment_name_hi": treatment["name_hi"],
        "category": treatment["category"],
        "specialty": treatment["specialty"],
        "city": city_name,
        "hospital_type": ht,
        "hospital_type_hi": HOSPITAL_LABELS[ht][1],
        "room_class": rc,
        "room_class_requested": (room_class or "semi_private").strip().lower(),
        "room_class_applied": rc,
        "room_class_hi": ROOM_LABELS[rc][1],
        "room_class_coerced": coerced,
        "room_note": "ICU is offered only for surgical admissions. This estimate uses a general ward." if coerced else None,
        "nights": treatment["nights"],
        "mid": mid,
        "low": low,
        "high": high,
        "confidence": confidence,
        "confidence_hi": confidence_hi,
        "confidence_note": f"{confidence_label_hi.capitalize()}: the range is {round((high - low) / mid * 100)} percent of the mid estimate.",
        "confidence_note_hi": f"{confidence_label_hi} भरोसा: अनुमान के मध्य से रेंज {round((high - low) / mid * 100)} प्रतिशत है।",
        "items": items,
        "groups": _groups_from_items(items, mid),
        "anchor_short": treatment["anchor_short"],
        "anchor_detail": treatment["anchor_detail"],
        "public_anchor": treatment["public_anchor"],
        "extra_costs": treatment.get("extra_costs", []),
        "source_note": SOURCE_NOTE,
        "disclaimer": DISCLAIMER_EN,
        "disclaimer_hi": DISCLAIMER_HI,
        "range_method": met["range_method"],
        "adjustments": {"city": cf, "hospital_type": tf, "room_class": rf},
        "icu_allowed": bool(treatment.get("icu_allowed")),
    }
