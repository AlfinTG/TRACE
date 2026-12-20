"""Basic health profile with explicit consent and a delete-my-data path."""
from __future__ import annotations

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import BillCheckLog, CarePlan, EstimateLog, HealthProfile, PlanItem, TriageLog, User
from ..security import require_user

router = APIRouter(prefix="/api/profile", tags=["profile"])


class ProfileIn(BaseModel):
    consent: bool = False
    full_name: str = Field(default="", max_length=120)
    age: int | None = Field(default=None, ge=0, le=120)
    sex: str = Field(default="", max_length=20)
    blood_group: str = Field(default="", max_length=10)
    allergies: str = Field(default="", max_length=300)
    conditions: str = Field(default="", max_length=300)
    emergency_contact: str = Field(default="", max_length=120)


def _serialize(profile: HealthProfile | None) -> dict:
    if profile is None:
        return {"exists": False, "consent": False, "profile": None}
    return {
        "exists": True,
        "consent": profile.consent,
        "profile": {
            "full_name": profile.full_name,
            "age": profile.age,
            "sex": profile.sex,
            "blood_group": profile.blood_group,
            "allergies": profile.allergies,
            "conditions": profile.conditions,
            "emergency_contact": profile.emergency_contact,
            "updated_at": profile.updated_at.isoformat() if profile.updated_at else None,
        },
        "note": "Your profile is stored only for this demo account. Do not enter real medical records.",
    }


@router.get("")
def get_profile(db: Session = Depends(get_db), user: User = Depends(require_user)):
    return _serialize(db.get(HealthProfile, user.id))


@router.put("")
def put_profile(payload: ProfileIn, db: Session = Depends(get_db), user: User = Depends(require_user)):
    profile = db.get(HealthProfile, user.id)
    if profile is None:
        profile = HealthProfile(user_id=user.id)
        db.add(profile)
    profile.consent = payload.consent
    if payload.consent:
        profile.full_name = payload.full_name.strip()
        profile.age = payload.age
        profile.sex = payload.sex.strip()
        profile.blood_group = payload.blood_group.strip()
        profile.allergies = payload.allergies.strip()
        profile.conditions = payload.conditions.strip()
        profile.emergency_contact = payload.emergency_contact.strip()
    else:
        # Without consent, TRACE does not keep health details.
        profile.full_name = ""
        profile.age = None
        profile.sex = ""
        profile.blood_group = ""
        profile.allergies = ""
        profile.conditions = ""
        profile.emergency_contact = ""
    db.commit()
    db.refresh(profile)
    return _serialize(profile)


@router.delete("")
def delete_profile_data(db: Session = Depends(get_db), user: User = Depends(require_user)):
    profile = db.get(HealthProfile, user.id)
    if profile is not None:
        db.delete(profile)
    plan_ids = list(db.scalars(select(CarePlan.id).where(CarePlan.user_id == user.id)))
    if plan_ids:
        db.execute(delete(PlanItem).where(PlanItem.plan_id.in_(plan_ids)))
        from ..models import Expense
        db.execute(delete(Expense).where(Expense.plan_id.in_(plan_ids)))
        db.execute(delete(CarePlan).where(CarePlan.id.in_(plan_ids)))
    # Unlink activity logs from the account. Aggregate counts stay honest without keeping a link to the person.
    db.execute(update(TriageLog).where(TriageLog.user_id == user.id).values(user_id=None))
    db.execute(update(EstimateLog).where(EstimateLog.user_id == user.id).values(user_id=None))
    db.execute(update(BillCheckLog).where(BillCheckLog.user_id == user.id).values(user_id=None))
    db.commit()
    return {"deleted": True, "plans_deleted": len(plan_ids), "message": "Your health profile and care plans are deleted. Activity logs are no longer linked to your account."}
