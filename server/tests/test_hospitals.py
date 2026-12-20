"""Integration tests for Find Care Near You (/api/areas, /api/hospitals, /api/hospitals/{id})."""
from __future__ import annotations

import sys
from pathlib import Path

from fastapi.testclient import TestClient

SERVER_DIR = Path(__file__).resolve().parents[1]
if str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))

from app.main import app  # noqa: E402


def test_areas_and_hospitals_filters():
    with TestClient(app) as client:
        areas_res = client.get("/api/areas")
        assert areas_res.status_code == 200
        areas = areas_res.json()["areas"]
        assert len(areas) == 19
        assert any(a["city"] == "Indore" for a in areas)
        assert any(a["city"] == "Bhopal" for a in areas)

        indore = client.get("/api/hospitals", params={"city": "Indore", "area": "indore-vijay-nagar"})
        assert indore.status_code == 200
        idata = indore.json()
        assert idata["count"] > 0
        assert all(i["city"] == "Indore" and i["distance_km"] is not None for i in idata["items"])

        bhopal = client.get("/api/hospitals", params={"city": "Bhopal", "area": "bhopal-mp-nagar", "emergency": "true"})
        assert bhopal.status_code == 200
        bdata = bhopal.json()
        assert bdata["count"] > 0
        assert all(i["city"] == "Bhopal" and i["emergency"] is True for i in bdata["items"])

        combined = client.get(
            "/api/hospitals",
            params={
                "city": "Indore",
                "area": "indore-vijay-nagar",
                "max_distance_km": 10,
                "specialty": "cardiology",
                "band": "premium",
                "service": "icu",
                "treatment_id": "angioplasty",
            },
        )
        assert combined.status_code == 200
        cdata = combined.json()
        assert cdata["count"] >= 1
        assert all(i["distance_km"] <= 10 and i["sample_price"] is not None for i in cdata["items"])

        empty = client.get("/api/hospitals", params={"city": "Indore", "area": "indore-vijay-nagar", "max_distance_km": 0})
        assert empty.status_code == 200
        assert empty.json()["count"] == 0

        invalid = client.get("/api/hospitals", params={"max_distance_km": -5})
        assert invalid.status_code == 422

        first_id = idata["items"][0]["id"]
        detail = client.get(f"/api/hospitals/{first_id}")
        assert detail.status_code == 200
        assert detail.json()["facility"]["id"] == first_id
