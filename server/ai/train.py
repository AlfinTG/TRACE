"""Train both TRACE models. Run: python -m ai.train (from the server folder)."""
from __future__ import annotations

import json
import threading
from pathlib import Path

from . import cost_model, triage_model

ARTIFACTS_DIR = Path(__file__).resolve().parent / "artifacts"
REQUIRED = ["triage_model.joblib", "triage_metrics.json", "cost_model.joblib", "cost_metrics.json"]
_LOCK = threading.Lock()


def artifacts_ready() -> bool:
    return all((ARTIFACTS_DIR / name).exists() for name in REQUIRED)


def ensure_trained() -> None:
    if artifacts_ready():
        return
    with _LOCK:
        if artifacts_ready():
            return
        train_all()


def train_all() -> dict:
    triage_metrics = triage_model.train()
    cost_metrics = cost_model.train()
    return {"triage": triage_metrics, "cost": cost_metrics}


def main() -> None:
    result = train_all()
    t, c = result["triage"], result["cost"]
    print(f"Triage rows: {t['rows']} (train {t['train_rows']}, test {t['test_rows']})")
    print(f"Triage test accuracy: {t['test_accuracy']:.4f}, macro F1: {t['macro_f1']:.4f}")
    print(f"Cost rows: {c['rows']} (train {c['train_rows']}, test {c['test_rows']})")
    print(f"Cost MAE: {c['mae']:.2f}, RMSE: {c['rmse']:.2f}, R2: {c['r2']:.4f}, MAPE: {c['mape_percent']:.2f}%")
    print(f"Range quantiles: low {c['range_low_q']:.4f}, high {c['range_high_q']:.4f}")
    print(json.dumps({"artifacts": str(ARTIFACTS_DIR)}))
    # Prime metrics cache in this process
    cost_model._MODEL = None
    triage_model._PIPELINE = None


if __name__ == "__main__":
    main()
