"""Hospital and doctor discovery routes."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

import ai

from ..database import get_db
from ..models import Facility, PriceEntry
from ..services.geo import find_area, haversine_km, normalize_city_param

router = APIRouter(prefix="/api/hospitals", tags=["hospitals"])

SAMPLE_NOTE = "Facility names are real public names used as sample listings. Coordinates are approximate and sample prices are not real hospital charges. Doctor entries are role-based sample profiles."


def _facility_base(fac: Facility) -> dict:
    return {
        "id": fac.id,
        "name": fac.name,
        "kind": fac.kind,
        "city": fac.city,
        "area": fac.area,
        "address": fac.address,
        "lat": fac.lat,
        "lon": fac.lon,
        "type": fac.type,
        "price_band": fac.price_band,
        "price_index": fac.price_index,
        "emergency": fac.emergency,
        "specialties": fac.specialties or [],
        "services": fac.services or [],
        "description": fac.description,
    }


@router.get("")
def list_hospitals(
    city: str | None = None,
    specialty: str | None = None,
    service: str | None = None,
    band: str | None = None,
    emergency: bool | None = None,
    kind: str | None = None,
    area: str | None = None,
    max_distance_km: float | None = Query(default=None, ge=0, le=200),
    treatment_id: str | None = None,
    max_cost: int | None = Query(default=None, ge=0),
    q: str | None = None,
    db: Session = Depends(get_db),
):
    city_name = normalize_city_param(city)
    stmt = select(Facility)
    if city_name:
        stmt = stmt.where(Facility.city == city_name)
    if band:
        stmt = stmt.where(Facility.price_band == band.strip().lower())
    if emergency is not None:
        stmt = stmt.where(Facility.emergency == emergency)
    if kind:
        stmt = stmt.where(Facility.kind == kind)
    facilities = list(db.scalars(stmt.order_by(Facility.name)))

    if specialty:
        facilities = [f for f in facilities if specialty in (f.specialties or [])]
    if service:
        facilities = [f for f in facilities if service in (f.services or [])]
    if q:
        needle = q.strip().lower()
        facilities = [f for f in facilities if needle in f.name.lower() or needle in f.area.lower() or needle in (f.description or "").lower()]

    price_map: dict[int, PriceEntry] = {}
    if treatment_id:
        for entry in db.scalars(select(PriceEntry).where(PriceEntry.treatment_slug == treatment_id)):
            price_map[entry.facility_id] = entry
        if max_cost is not None:
            facilities = [f for f in facilities if f.id in price_map and price_map[f.id].price <= max_cost]

    area_row = find_area(area)
    items = []
    for fac in facilities:
        item = _facility_base(fac)
        has_coords = fac.lat is not None and fac.lon is not None
        item["distance_km"] = round(haversine_km(area_row["lat"], area_row["lon"], fac.lat, fac.lon), 1) if (area_row and has_coords) else None
        if treatment_id:
            entry = price_map.get(fac.id)
            item["sample_price"] = entry.price if entry else None
            item["sample_price_basis"] = entry.basis if entry else None
        item["doctor_count"] = len(fac.doctors or [])
        items.append(item)

    if max_distance_km is not None and area_row is not None:
        items = [i for i in items if i["distance_km"] is not None and i["distance_km"] <= max_distance_km]
    if area_row is not None:
        items.sort(key=lambda i: (i["distance_km"] is None, i["distance_km"] if i["distance_km"] is not None else 0.0, i["name"]))
    elif treatment_id:
        items.sort(key=lambda i: (i.get("sample_price") is None, i.get("sample_price") or 0, i["name"]))
    else:
        items.sort(key=lambda i: (i["city"], i["name"]))

    return {
        "items": items,
        "count": len(items),
        "area": {"id": area_row["id"], "name": area_row["name"], "name_hi": area_row.get("name_hi", area_row["name"]), "city": area_row["city"]} if area_row else None,
        "distance_note": "Distances are straight-line kilometres from the area centre on approximate sample coordinates." if area_row else None,
        "treatment_id": treatment_id,
        "sample_note": SAMPLE_NOTE,
        "price_note": "sample_price is a synthetic sample estimate for a semi-private room, not a hospital charge.",
        "last_updated": "20 December 2026",
    }


@router.get("/{facility_id}")
def get_hospital(facility_id: int, db: Session = Depends(get_db)):
    fac = db.get(Facility, facility_id)
    if fac is None:
        raise HTTPException(status_code=404, detail="Hospital not found.")
    treatments = {t["slug"]: t for t in ai.cost_model.load_treatments()}
    prices = []
    for entry in sorted(fac.prices, key=lambda p: p.treatment_slug):
        t = treatments.get(entry.treatment_slug)
        prices.append(
            {
                "id": entry.id,
                "treatment_id": entry.treatment_slug,
                "treatment_name": t["name"] if t else entry.treatment_slug,
                "treatment_name_hi": t["name_hi"] if t else entry.treatment_slug,
                "price": entry.price,
                "basis": entry.basis,
                "updated_at": entry.updated_at.isoformat() if entry.updated_at else None,
            }
        )
    item = _facility_base(fac)
    item["doctors"] = fac.doctors or []
    item["prices"] = prices
    return {
        "facility": item,
        "sample_note": SAMPLE_NOTE,
        "doctor_note": "Doctor entries are role-based sample profiles, not real doctors. Fees shown are sample amounts.",
        "price_note": "Every sample price is a synthetic estimate, not this hospital's charge.",
    }
