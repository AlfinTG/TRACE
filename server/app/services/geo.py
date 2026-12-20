"""Distance helpers. Distances use straight-line haversine on sample coordinates."""
from __future__ import annotations

import json
import math

from ..config import DATA_DIR

_AREA_CACHE: list[dict] | None = None


def load_areas() -> list[dict]:
    global _AREA_CACHE
    if _AREA_CACHE is None:
        _AREA_CACHE = json.loads((DATA_DIR / "areas.json").read_text(encoding="utf-8"))["areas"]
    return _AREA_CACHE


def find_area(area_id: str | None) -> dict | None:
    if not area_id:
        return None
    for area in load_areas():
        if area["id"] == area_id:
            return area
    return None


def default_area(city: str | None) -> dict:
    city_name = (city or "Indore").strip().lower()
    for area in load_areas():
        if area["city"].lower() == city_name and area["name"] in ("Vijay Nagar", "MP Nagar"):
            return area
    for area in load_areas():
        if area["city"].lower() == city_name:
            return area
    return {"id": "indore-vijay-nagar", "name": "Vijay Nagar", "name_hi": "विजय नगर", "city": "Indore", "lat": 22.7524, "lon": 75.8937}


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    radius = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * radius * math.asin(math.sqrt(a))


def normalize_city_param(city: str | None) -> str | None:
    if city is None or str(city).strip() in ("", "all", "All"):
        return None
    value = str(city).strip().lower()
    if value in ("indore", "bhopal"):
        return value.capitalize()
    return str(city).strip().capitalize()
