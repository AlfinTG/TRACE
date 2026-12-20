"""Admin routes. All routes need an admin session."""
from __future__ import annotations

from collections import Counter

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

import ai

from ..database import get_db
from ..models import BillCheckLog, CarePlan, EstimateLog, Facility, PriceEntry, TriageLog, User
from ..security import require_admin

router = APIRouter(prefix="/api/admin", tags=["admin"])

CITIES = ["Indore", "Bhopal"]
KINDS = ["hospital", "eye_hospital", "clinic", "diagnostic_center"]
TYPES = ["government", "trust", "private"]
BANDS = ["budget", "standard", "premium"]
SPECIALTY_CHOICES = list(ai.SPECIALTY_KEYS)
SERVICE_CHOICES = [
    "emergency", "icu", "ambulance", "blood_bank", "dialysis", "imaging", "pharmacy", "lab", "day_care",
    "maternity", "nicu", "physiotherapy", "cath_lab", "vaccination", "home_collection",
]


class FacilityIn(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    kind: str = "hospital"
    city: str = "Indore"
    area: str = Field(min_length=1, max_length=120)
    address: str = Field(min_length=2, max_length=300)
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    type: str = "private"
    price_band: str = "standard"
    price_index: float = Field(default=1.0, ge=0.5, le=2.0)
    emergency: bool = False
    specialties: list[str] = Field(default_factory=list)
    services: list[str] = Field(default_factory=list)
    description: str = Field(default="", max_length=1000)
    doctors: list[dict] = Field(default_factory=list)


class FacilityPatch(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=200)
    kind: str | None = None
    city: str | None = None
    area: str | None = Field(default=None, min_length=1, max_length=120)
    address: str | None = Field(default=None, min_length=2, max_length=300)
    lat: float | None = Field(default=None, ge=-90, le=90)
    lon: float | None = Field(default=None, ge=-180, le=180)
    type: str | None = None
    price_band: str | None = None
    price_index: float | None = Field(default=None, ge=0.5, le=2.0)
    emergency: bool | None = None
    specialties: list[str] | None = None
    services: list[str] | None = None
    description: str | None = Field(default=None, max_length=1000)
    doctors: list[dict] | None = None


class PriceIn(BaseModel):
    treatment_id: str
    price: int = Field(gt=0)
    basis: str = Field(default="Synthetic sample price edited by admin", max_length=300)


class PricePatch(BaseModel):
    price: int | None = Field(default=None, gt=0)
    basis: str | None = Field(default=None, max_length=300)


def _validate_facility(data: dict) -> None:
    if "city" in data and data["city"] not in CITIES:
        raise HTTPException(status_code=422, detail="city must be Indore or Bhopal.")
    if "type" in data and data["type"] not in TYPES:
        raise HTTPException(status_code=422, detail="type must be government, trust or private.")
    if "price_band" in data and data["price_band"] not in BANDS:
        raise HTTPException(status_code=422, detail="price_band must be budget, standard or premium.")
    if "kind" in data and data["kind"] not in KINDS:
        raise HTTPException(status_code=422, detail="kind must be hospital, eye_hospital, clinic or diagnostic_center.")
    if "specialties" in data and data["specialties"] is not None:
        bad = [s for s in data["specialties"] if s not in SPECIALTY_CHOICES]
        if bad:
            raise HTTPException(status_code=422, detail=f"Unknown specialties: {', '.join(bad)}")
    if "services" in data and data["services"] is not None:
        bad = [s for s in data["services"] if s not in SERVICE_CHOICES]
        if bad:
            raise HTTPException(status_code=422, detail=f"Unknown services: {', '.join(bad)}")


def _facility_admin(fac: Facility) -> dict:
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
        "doctors": fac.doctors or [],
        "prices": [
            {"id": p.id, "treatment_id": p.treatment_slug, "price": p.price, "basis": p.basis}
            for p in sorted(fac.prices, key=lambda p: p.treatment_slug)
        ],
        "updated_at": fac.updated_at.isoformat() if fac.updated_at else None,
    }


@router.get("/stats")
def admin_stats(db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    triage_rows = list(db.scalars(select(TriageLog)))
    specialty_counts = Counter(row.top_specialty for row in triage_rows)
    demand_specialty = [
        {
            "specialty": key,
            "label": "Emergency red flag" if key == "emergency" else ("Unknown" if key == "unknown" else ai.SPECIALTIES.get(key, {}).get("name", key)),
            "label_hi": "आपातकालीन चेतावनी" if key == "emergency" else ("अज्ञात" if key == "unknown" else ai.SPECIALTIES.get(key, {}).get("name_hi", key)),
            "count": count,
        }
        for key, count in specialty_counts.most_common()
    ]
    city_counts = Counter(row.city for row in triage_rows)
    demand_city = [{"city": city, "count": count} for city, count in city_counts.most_common()]
    verdicts = Counter(row.verdict for row in db.scalars(select(BillCheckLog)))
    recent = list(db.scalars(select(TriageLog).order_by(TriageLog.created_at.desc()).limit(10)))
    card = ai.model_card()
    treatment_counts = Counter(row.treatment_slug for row in db.scalars(select(EstimateLog)))
    facilities_by_city = Counter(f.city for f in db.scalars(select(Facility)))
    return {
        "counts": {
            "users": db.scalar(select(func.count(User.id))) or 0,
            "patients": db.scalar(select(func.count(User.id)).where(User.role == "patient")) or 0,
            "admins": db.scalar(select(func.count(User.id)).where(User.role == "admin")) or 0,
            "facilities": db.scalar(select(func.count(Facility.id))) or 0,
            "price_entries": db.scalar(select(func.count(PriceEntry.id))) or 0,
            "care_plans": db.scalar(select(func.count(CarePlan.id))) or 0,
            "estimates": db.scalar(select(func.count(EstimateLog.id))) or 0,
            "bill_checks": db.scalar(select(func.count(BillCheckLog.id))) or 0,
            "triage_queries": len(triage_rows),
            "emergency_flags": sum(1 for row in triage_rows if row.emergency),
        },
        "facilities_by_city": [{"city": c, "count": n} for c, n in facilities_by_city.most_common()],
        "demand_by_specialty": demand_specialty,
        "demand_by_city": demand_city,
        "estimates_by_treatment": [{"treatment_id": t, "count": n} for t, n in treatment_counts.most_common()],
        "bill_check_verdicts": [{"verdict": v, "count": n} for v, n in verdicts.most_common()],
        "recent_queries": [
            {
                "id": row.id,
                "query": row.query,
                "top_specialty": row.top_specialty,
                "confidence": row.confidence,
                "emergency": row.emergency,
                "city": row.city,
                "language": row.language,
                "created_at": row.created_at.isoformat() if row.created_at else None,
            }
            for row in recent
        ],
        "models": {
            "triage": {k: card["triage"][k] for k in ("model", "rows", "test_accuracy", "macro_f1", "trained_at")},
            "cost": {k: card["cost"][k] for k in ("model", "rows", "mae", "r2", "mape_percent", "trained_at")},
            "triage_classes": card["triage"]["classes"],
            "cost_features": card["cost"]["features"],
        },
        "data_sources": card["data"]["anchors"],
        "synthetic_disclosure": card["data"]["disclosure"],
        "choices": {"cities": CITIES, "kinds": KINDS, "types": TYPES, "bands": BANDS, "specialties": SPECIALTY_CHOICES, "services": SERVICE_CHOICES, "treatments": ai.TREATMENT_IDS},
    }


@router.get("/facilities")
def admin_facilities(db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    facilities = list(db.scalars(select(Facility).order_by(Facility.city, Facility.name)))
    return {"facilities": [_facility_admin(f) for f in facilities], "count": len(facilities)}


@router.post("/facilities", status_code=201)
def admin_create_facility(payload: FacilityIn, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    data = payload.model_dump()
    _validate_facility(data)
    fac = Facility(**data)
    db.add(fac)
    db.commit()
    db.refresh(fac)
    return {"facility": _facility_admin(fac)}


@router.put("/facilities/{facility_id}")
def admin_update_facility(facility_id: int, payload: FacilityPatch, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    fac = db.get(Facility, facility_id)
    if fac is None:
        raise HTTPException(status_code=404, detail="Hospital not found.")
    data = payload.model_dump(exclude_unset=True)
    _validate_facility(data)
    for key, value in data.items():
        if value is not None:
            setattr(fac, key, value)
    db.commit()
    db.refresh(fac)
    return {"facility": _facility_admin(fac)}


@router.delete("/facilities/{facility_id}")
def admin_delete_facility(facility_id: int, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    fac = db.get(Facility, facility_id)
    if fac is None:
        raise HTTPException(status_code=404, detail="Hospital not found.")
    db.delete(fac)
    db.commit()
    return {"deleted": True, "id": facility_id}


@router.post("/facilities/{facility_id}/prices", status_code=201)
def admin_upsert_price(facility_id: int, payload: PriceIn, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    fac = db.get(Facility, facility_id)
    if fac is None:
        raise HTTPException(status_code=404, detail="Hospital not found.")
    if payload.treatment_id not in ai.TREATMENT_IDS:
        raise HTTPException(status_code=422, detail="Unknown treatment_id.")
    entry = db.scalar(select(PriceEntry).where(PriceEntry.facility_id == facility_id, PriceEntry.treatment_slug == payload.treatment_id))
    if entry is None:
        entry = PriceEntry(facility_id=facility_id, treatment_slug=payload.treatment_id, price=payload.price, basis=payload.basis)
        db.add(entry)
    else:
        entry.price = payload.price
        entry.basis = payload.basis
    db.commit()
    db.refresh(fac)
    return {"facility": _facility_admin(fac)}


@router.put("/prices/{price_id}")
def admin_update_price(price_id: int, payload: PricePatch, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    entry = db.get(PriceEntry, price_id)
    if entry is None:
        raise HTTPException(status_code=404, detail="Price entry not found.")
    if payload.price is not None:
        entry.price = payload.price
    if payload.basis is not None:
        entry.basis = payload.basis
    db.commit()
    fac = db.get(Facility, entry.facility_id)
    return {"facility": _facility_admin(fac)}


@router.delete("/prices/{price_id}")
def admin_delete_price(price_id: int, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    entry = db.get(PriceEntry, price_id)
    if entry is None:
        raise HTTPException(status_code=404, detail="Price entry not found.")
    facility_id = entry.facility_id
    db.delete(entry)
    db.commit()
    fac = db.get(Facility, facility_id)
    return {"facility": _facility_admin(fac)}
