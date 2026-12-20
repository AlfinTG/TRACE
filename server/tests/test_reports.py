"""Tests for TRACE Report Reader (server/ai/report_reader.py & /api/reports/summarize)."""
from __future__ import annotations

import sys
from pathlib import Path

from fastapi.testclient import TestClient

SERVER_DIR = Path(__file__).resolve().parents[1]
if str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))

from ai.report_reader import SAMPLE_REPORTS, summarize_report  # noqa: E402
from app.main import app  # noqa: E402


def test_report_reader_samples_and_new_analytes():
    for sample in SAMPLE_REPORTS:
        res = summarize_report(sample["text"])
        assert res["total_count"] > 0
        assert res["summary"]

    custom = summarize_report("Hemoglobin 6.5 g/dL, HDL 35 mg/dL, Vitamin B12 180 pg/mL, Uric Acid 8.1 mg/dL")
    assert custom["total_count"] == 4
    assert custom["abnormal_count"] == 4
    assert custom["critical_count"] == 1
    assert "Urgent:" in custom["summary"]


def test_reports_api_endpoint():
    with TestClient(app) as client:
        res = client.post("/api/reports/summarize", json={"text": SAMPLE_REPORTS[0]["text"]})
        assert res.status_code == 200
        data = res.json()
        assert data["total_count"] == 8
        assert data["abnormal_count"] == 5
