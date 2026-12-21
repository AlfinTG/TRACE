"""Basic health profile with explicit consent and a delete-my-data path."""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import BillCheckLog, CarePlan, DocumentAccessLog, EstimateLog, FamilyMember, HealthProfile, PlanItem, TriageLog, User
from ..security import require_user

router = APIRouter(prefix="/api/profile", tags=["profile"])


class ProfileIn(BaseModel):
    consent: bool = False
    full_name: str = Field(default="", max_length=120)
    age: int | None = Field(default=None, ge=0, le=120)
    sex: str = Field(default="", max_length=20)
    city: str = Field(default="Indore", max_length=60)
    phone: str = Field(default="", max_length=30)
    blood_group: str = Field(default="", max_length=10)
    allergies: str = Field(default="", max_length=300)
    conditions: str = Field(default="", max_length=300)
    insurance_provider: str = Field(default="", max_length=120)
    policy_type: str = Field(default="", max_length=60)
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
            "city": profile.city or "Indore",
            "phone": profile.phone or "",
            "blood_group": profile.blood_group,
            "allergies": profile.allergies,
            "conditions": profile.conditions,
            "insurance_provider": profile.insurance_provider or "",
            "policy_type": profile.policy_type or "",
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
        city_val = payload.city.strip().lower()
        profile.city = "Bhopal" if city_val == "bhopal" else "Indore"
        profile.phone = payload.phone.strip()
        profile.blood_group = payload.blood_group.strip()
        profile.allergies = payload.allergies.strip()
        profile.conditions = payload.conditions.strip()
        profile.insurance_provider = payload.insurance_provider.strip()
        profile.policy_type = payload.policy_type.strip()
        profile.emergency_contact = payload.emergency_contact.strip()
    else:
        # Without consent, TRACE does not keep health details.
        profile.full_name = ""
        profile.age = None
        profile.sex = ""
        profile.city = "Indore"
        profile.phone = ""
        profile.blood_group = ""
        profile.allergies = ""
        profile.conditions = ""
        profile.insurance_provider = ""
        profile.policy_type = ""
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
    db.execute(delete(FamilyMember).where(FamilyMember.user_id == user.id))
    db.commit()
    return {"deleted": True, "plans_deleted": len(plan_ids), "message": "Your health profile and care plans are deleted. Activity logs are no longer linked to your account."}


class FamilyMemberIn(BaseModel):
    full_name: str = Field(..., min_length=1, max_length=120)
    relation: str = Field(default="dependent", max_length=40)
    age: int | None = Field(default=None, ge=0, le=120)
    sex: str = Field(default="", max_length=20)
    city: str = Field(default="Indore", max_length=60)
    conditions: str = Field(default="", max_length=300)
    blood_group: str = Field(default="", max_length=10)
    allergies: str = Field(default="", max_length=300)
    is_minor: bool | None = None
    consent_granted: bool = True


class FamilyMemberPatch(BaseModel):
    full_name: str | None = Field(default=None, min_length=1, max_length=120)
    relation: str | None = Field(default=None, max_length=40)
    age: int | None = Field(default=None, ge=0, le=120)
    sex: str | None = Field(default=None, max_length=20)
    city: str | None = Field(default=None, max_length=60)
    conditions: str | None = Field(default=None, max_length=300)
    blood_group: str | None = Field(default=None, max_length=10)
    allergies: str | None = Field(default=None, max_length=300)
    is_minor: bool | None = None


def _serialize_member(m: FamilyMember) -> dict:
    return {
        "id": m.id,
        "full_name": m.full_name,
        "relation": m.relation,
        "age": m.age,
        "sex": m.sex,
        "city": m.city,
        "conditions": m.conditions,
        "blood_group": getattr(m, "blood_group", "") or "",
        "allergies": getattr(m, "allergies", "") or "",
        "is_minor": bool(getattr(m, "is_minor", False)),
        "consent_granted": bool(getattr(m, "consent_granted", True)),
        "consent_revoked_at": m.consent_revoked_at.isoformat() if getattr(m, "consent_revoked_at", None) else None,
    }


@router.get("/family")
def list_family_members(db: Session = Depends(get_db), user: User = Depends(require_user)):
    rows = db.scalars(select(FamilyMember).where(FamilyMember.user_id == user.id).order_by(FamilyMember.id.asc())).all()
    return {"members": [_serialize_member(m) for m in rows]}


@router.post("/family", status_code=201)
def create_family_member(payload: FamilyMemberIn, db: Session = Depends(get_db), user: User = Depends(require_user)):
    city_val = "Bhopal" if payload.city.strip().lower() == "bhopal" else "Indore"
    rel = payload.relation.strip() or "dependent"
    minor_flag = payload.is_minor if payload.is_minor is not None else (rel.lower() in ("child", "son", "daughter") or (payload.age is not None and payload.age < 18))
    member = FamilyMember(
        user_id=user.id,
        full_name=payload.full_name.strip(),
        relation=rel,
        age=payload.age,
        sex=payload.sex.strip(),
        city=city_val,
        conditions=payload.conditions.strip(),
        blood_group=payload.blood_group.strip(),
        allergies=payload.allergies.strip(),
        is_minor=minor_flag,
        consent_granted=payload.consent_granted,
        consent_revoked_at=None if payload.consent_granted else datetime.now(timezone.utc).replace(tzinfo=None),
    )
    db.add(member)
    db.commit()
    db.refresh(member)
    return {"member": _serialize_member(member)}


@router.patch("/family/{member_id}")
def update_family_member(member_id: int, payload: FamilyMemberPatch, db: Session = Depends(get_db), user: User = Depends(require_user)):
    member = db.get(FamilyMember, member_id)
    if member is None or member.user_id != user.id:
        raise HTTPException(status_code=404, detail="Family member not found")
    data = payload.model_dump(exclude_none=True)
    if "city" in data:
        data["city"] = "Bhopal" if data["city"].strip().lower() == "bhopal" else "Indore"
    for k, v in data.items():
        setattr(member, k, v.strip() if isinstance(v, str) else v)
    db.commit()
    db.refresh(member)
    return {"member": _serialize_member(member)}


@router.post("/family/{member_id}/consent")
def grant_family_consent(member_id: int, db: Session = Depends(get_db), user: User = Depends(require_user)):
    member = db.get(FamilyMember, member_id)
    if member is None or member.user_id != user.id:
        raise HTTPException(status_code=404, detail="Family member not found")
    member.consent_granted = True
    member.consent_revoked_at = None
    db.add(DocumentAccessLog(user_id=user.id, action="family_consent_granted", detail=f"member:{member_id}"))
    db.commit()
    db.refresh(member)
    return {"member": _serialize_member(member)}


@router.post("/family/{member_id}/revoke")
def revoke_family_consent(member_id: int, db: Session = Depends(get_db), user: User = Depends(require_user)):
    member = db.get(FamilyMember, member_id)
    if member is None or member.user_id != user.id:
        raise HTTPException(status_code=404, detail="Family member not found")
    member.consent_granted = False
    member.consent_revoked_at = datetime.now(timezone.utc).replace(tzinfo=None)
    db.add(DocumentAccessLog(user_id=user.id, action="family_consent_revoked", detail=f"member:{member_id}"))
    db.commit()
    db.refresh(member)
    return {"member": _serialize_member(member)}


@router.delete("/family/{member_id}")
def delete_family_member(member_id: int, db: Session = Depends(get_db), user: User = Depends(require_user)):
    member = db.get(FamilyMember, member_id)
    if member is None or member.user_id != user.id:
        raise HTTPException(status_code=404, detail="Family member not found")
    db.delete(member)
    db.commit()
    return {"deleted": True}
