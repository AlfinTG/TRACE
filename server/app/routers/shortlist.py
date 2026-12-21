"""Saved hospital shortlist and public read-only shared comparison routes."""
from __future__ import annotations

import secrets

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

import ai

from ..database import get_db
from ..models import Facility, SharedComparison, ShortlistItem, User
from ..security import get_current_user, require_user
from .estimate import CompareIn, compare as run_compare

router = APIRouter(prefix="/api", tags=["shortlist"])


class ShortlistIn(BaseModel):
    facility_id: int = Field(gt=0)


class ShareCompareIn(CompareIn):
    pass


def _serialize_facility(fac: Facility) -> dict:
    return {
        "id": fac.id,
        "name": fac.name,
        "kind": fac.kind,
        "city": fac.city,
        "area": fac.area,
        "address": fac.address,
        "type": fac.type,
        "price_band": fac.price_band,
        "emergency": fac.emergency,
        "specialties": fac.specialties or [],
    }


@router.get("/shortlist")
def list_shortlist(db: Session = Depends(get_db), user: User = Depends(require_user)):
    rows = db.scalars(
        select(Facility)
        .join(ShortlistItem, ShortlistItem.facility_id == Facility.id)
        .where(ShortlistItem.user_id == user.id)
        .order_by(ShortlistItem.created_at.desc())
    ).all()
    items = [_serialize_facility(f) for f in rows]
    return {"items": items, "facility_ids": [i["id"] for i in items], "count": len(items)}


@router.post("/shortlist")
def add_shortlist(payload: ShortlistIn, db: Session = Depends(get_db), user: User = Depends(require_user)):
    fac = db.get(Facility, payload.facility_id)
    if fac is None:
        raise HTTPException(status_code=404, detail="Hospital not found.")
    existing = db.scalar(
        select(ShortlistItem).where(ShortlistItem.user_id == user.id, ShortlistItem.facility_id == payload.facility_id)
    )
    if existing is None:
        db.add(ShortlistItem(user_id=user.id, facility_id=payload.facility_id))
        db.commit()
    return {"saved": True, "facility_id": payload.facility_id}


@router.delete("/shortlist/{facility_id}")
def remove_shortlist_path(facility_id: int, db: Session = Depends(get_db), user: User = Depends(require_user)):
    db.execute(delete(ShortlistItem).where(ShortlistItem.user_id == user.id, ShortlistItem.facility_id == facility_id))
    db.commit()
    return {"removed": True, "facility_id": facility_id}


@router.delete("/shortlist")
def remove_shortlist_query(
    facility_id: int = Query(gt=0),
    db: Session = Depends(get_db),
    user: User = Depends(require_user),
):
    db.execute(delete(ShortlistItem).where(ShortlistItem.user_id == user.id, ShortlistItem.facility_id == facility_id))
    db.commit()
    return {"removed": True, "facility_id": facility_id}


@router.post("/shared/compare")
def create_shared_compare(
    payload: ShareCompareIn,
    db: Session = Depends(get_db),
    user: User | None = Depends(get_current_user),
):
    # Validate inputs using existing compare logic before creating token
    run_compare(payload, db)
    ids = list(dict.fromkeys(payload.hospital_ids))
    token = secrets.token_urlsafe(10)
    city_name = ai.cost_model.normalize_city(payload.city)
    row = SharedComparison(
        token=token,
        user_id=user.id if user else None,
        treatment_slug=payload.treatment_id,
        city=city_name,
        room_class=payload.room_class,
        priority=payload.priority,
        hospital_ids=ids,
    )
    db.add(row)
    db.commit()
    return {"token": token, "share_path": f"/compare?share={token}"}


@router.get("/shared/compare/{token}")
def get_shared_compare(token: str, db: Session = Depends(get_db)):
    row = db.scalar(select(SharedComparison).where(SharedComparison.token == token))
    if row is None:
        raise HTTPException(status_code=404, detail="Shared comparison not found.")
    payload = CompareIn(
        treatment_id=row.treatment_slug,
        hospital_ids=row.hospital_ids,
        priority=row.priority,
        city=row.city.lower(),
        room_class=row.room_class,
    )
    data = run_compare(payload, db)
    data["shared"] = True
    data["token"] = row.token
    data["created_at"] = row.created_at.isoformat() if row.created_at else None
    return data
