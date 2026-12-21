"""Health, treatments, cities, areas, sources, model card and public stats."""
from __future__ import annotations

import json
from datetime import datetime, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

import ai

from ..config import DATA_DIR, LAST_UPDATED, is_sqlite
from ..database import get_db
from ..models import BillCheckLog, CarePlan, EstimateLog, Facility, PriceEntry, TriageLog, User
from ..services.geo import load_areas

router = APIRouter(prefix="/api", tags=["meta"])

TREATMENT_KIND_NOTE = "Every price is a synthetic sample estimate anchored to public Indian rate cards."


@router.get("/health")
def health(db: Session = Depends(get_db)):
    card = ai.model_card()
    return {
        "status": "ok",
        "service": "TRACE API",
        "database": "sqlite" if is_sqlite() else "postgres",
        "facilities": db.scalar(select(func.count(Facility.id))) or 0,
        "treatments": len(ai.TREATMENT_IDS),
        "models": {
            "triage": {"loaded": True, "test_accuracy": card["triage"]["test_accuracy"], "rows": card["triage"]["rows"]},
            "cost": {"loaded": True, "r2": card["cost"]["r2"], "mae": card["cost"]["mae"], "rows": card["cost"]["rows"]},
        },
        "time": datetime.now(timezone.utc).isoformat(),
    }


@router.get("/treatments")
def treatments():
    card = ai.model_card()
    return {
        "treatments": card["treatments"],
        "cities": [{"id": "indore", "name": "Indore", "name_hi": "इंदौर", "factor": 1.0}, {"id": "bhopal", "name": "Bhopal", "name_hi": "भोपाल", "factor": 0.96}],
        "hospital_types": ai.HOSPITAL_TYPES,
        "room_classes": ai.ROOM_CLASSES,
        "priorities": ai.PRIORITIES,
        "note": TREATMENT_KIND_NOTE,
        "last_updated": LAST_UPDATED,
    }


@router.get("/cities")
def cities():
    return {
        "cities": [
            {"id": "indore", "name": "Indore", "name_hi": "इंदौर", "factor": 1.0, "note": "Home city. PM-JAY Tier 2 city."},
            {"id": "bhopal", "name": "Bhopal", "name_hi": "भोपाल", "factor": 0.96, "note": "Sample second city. PM-JAY Tier 2 city."},
        ]
    }


@router.get("/areas")
def areas(city: str | None = None):
    items = load_areas()
    if city and city.lower() != "all":
        items = [a for a in items if a["city"].lower() == city.lower()]
    return {"areas": items, "note": "Area points are approximate sample coordinates."}


@router.get("/sources")
def sources():
    return json.loads((DATA_DIR / "sources.json").read_text(encoding="utf-8"))


@router.get("/emergency")
def emergency_facilities(city: str | None = "Indore", area: str | None = None, db: Session = Depends(get_db)):
    from ..services.geo import find_area, haversine_km, normalize_city_param

    city_name = normalize_city_param(city) or "Indore"
    area_row = find_area(area)
    facs = list(
        db.scalars(
            select(Facility).where(Facility.city == city_name, Facility.emergency.is_(True)).order_by(Facility.name)
        )
    )
    items = []
    for fac in facs:
        has_coords = fac.lat is not None and fac.lon is not None
        dist = round(haversine_km(area_row["lat"], area_row["lon"], fac.lat, fac.lon), 1) if (area_row and has_coords) else None
        items.append(
            {
                "id": fac.id,
                "name": fac.name,
                "city": fac.city,
                "area": fac.area,
                "address": fac.address,
                "type": fac.type,
                "lat": fac.lat,
                "lon": fac.lon,
                "distance_km": dist,
            }
        )
    if area_row is not None:
        items.sort(key=lambda i: (i["distance_km"] is None, i["distance_km"] or 0.0, i["name"]))
    return {
        "city": city_name,
        "emergency_numbers": {"ambulance": "108", "national": "112", "mental_health": "14416"},
        "items": items,
        "count": len(items),
    }


@router.get("/model-card")
def model_card():
    return ai.model_card()


@router.get("/stats")
def stats(db: Session = Depends(get_db)):
    card = ai.model_card()
    return {
        "facilities": db.scalar(select(func.count(Facility.id))) or 0,
        "facilities_indore": db.scalar(select(func.count(Facility.id)).where(Facility.city == "Indore")) or 0,
        "facilities_bhopal": db.scalar(select(func.count(Facility.id)).where(Facility.city == "Bhopal")) or 0,
        "price_entries": db.scalar(select(func.count(PriceEntry.id))) or 0,
        "treatments": len(ai.TREATMENT_IDS),
        "specialties": len(ai.SPECIALTY_KEYS),
        "triage": {"rows": card["triage"]["rows"], "test_accuracy": card["triage"]["test_accuracy"], "macro_f1": card["triage"]["macro_f1"]},
        "cost": {"rows": card["cost"]["rows"], "mae": card["cost"]["mae"], "r2": card["cost"]["r2"]},
        "estimates_generated": db.scalar(select(func.count(EstimateLog.id))) or 0,
        "queries_answered": db.scalar(select(func.count(TriageLog.id))) or 0,
        "bill_checks_run": db.scalar(select(func.count(BillCheckLog.id))) or 0,
        "last_updated": LAST_UPDATED,
    }
