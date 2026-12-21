"""TRACE Blood Bank Discovery, Donor Assistance & Blood Request Router."""
from __future__ import annotations

import hashlib
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import (
    BloodAbuseReport,
    BloodBank,
    BloodDonorProfile,
    BloodRequest,
    BloodRequestResponse,
    FamilyMember,
    User,
)
from ..rate_limit import rate_limit
from ..security import require_user
from ..services.blood_intelligence import (
    SUPPORTED_BLOOD_GROUPS,
    parse_blood_group,
    search_blood_banks_service,
)

router = APIRouter(prefix="/api/blood", tags=["blood"])

VALID_COMPONENTS = {"whole_blood", "prbc", "platelets", "plasma"}
VALID_URGENCY = {"routine", "urgent", "emergency"}
VALID_REQ_STATUSES = {
    "submitted",
    "verification_pending",
    "blood_bank_contacted",
    "donor_assistance_requested",
    "response_received",
    "fulfilled",
    "cancelled",
    "expired",
}


class DonorRegisterIn(BaseModel):
    blood_group: str = Field(min_length=2, max_length=12)
    city: str = Field(default="Indore", max_length=60)
    preferred_areas: list[str] = Field(default_factory=list)
    phone: str = Field(min_length=8, max_length=20)
    available: bool = True
    consent_granted: bool = True
    eligibility_ack: bool = True
    last_donated_date: str = Field(default="", max_length=30)


class PhoneVerifyIn(BaseModel):
    code: str = Field(min_length=4, max_length=8)


class BloodRequestIn(BaseModel):
    family_member_id: int | None = None
    blood_group: str = Field(min_length=2, max_length=12)
    component: str = Field(default="whole_blood")
    city: str = Field(default="Indore", max_length=60)
    hospital_name: str = Field(default="", max_length=180)
    required_date: str = Field(default="", max_length=30)
    urgency: str = Field(default="urgent")
    notes: str = Field(default="", max_length=1000)
    idempotency_key: str | None = Field(default=None, max_length=80)


class BloodRequestPatch(BaseModel):
    status: str | None = None
    notes: str | None = Field(default=None, max_length=1000)
    required_date: str | None = Field(default=None, max_length=30)


class DonorRespondIn(BaseModel):
    response_status: str = Field(default="interested")
    note: str = Field(default="", max_length=300)


class AbuseReportIn(BaseModel):
    target_type: str = Field(default="request")
    target_id: int
    reason: str = Field(min_length=5, max_length=300)


def _normalize_group(raw: str) -> str:
    parsed = parse_blood_group(raw)
    up = (parsed or raw.strip().upper())
    if up not in SUPPORTED_BLOOD_GROUPS:
        raise HTTPException(status_code=400, detail=f"Unsupported blood group. Supported: {', '.join(SUPPORTED_BLOOD_GROUPS)}")
    return up


def _mask_phone(phone: str) -> str:
    digits = "".join(c for c in phone if c.isdigit())
    if len(digits) < 8:
        raise HTTPException(status_code=400, detail="Valid phone number (at least 8 digits) required")
    return f"******{digits[-4:]}"


def _serialize_request(r: BloodRequest) -> dict:
    return {
        "id": r.id,
        "family_member_id": r.family_member_id,
        "blood_group": r.blood_group,
        "component": r.component,
        "city": r.city,
        "hospital_name": r.hospital_name,
        "required_date": r.required_date,
        "urgency": r.urgency,
        "notes": r.notes,
        "status": r.status,
        "contacted_banks": r.contacted_banks or [],
        "responses_count": len(r.responses or []),
        "created_at": r.created_at.isoformat() if r.created_at else None,
    }


@router.get("/banks")
def list_blood_banks(
    city: str = Query(default=""),
    pin_code: str = Query(default=""),
    q: str = Query(default=""),
    blood_group: str = Query(default=""),
    component: str = Query(default=""),
    lat: float | None = Query(default=None),
    lon: float | None = Query(default=None),
    limit: int = Query(default=6, ge=1, le=20),
    db: Session = Depends(get_db),
):
    bg = parse_blood_group(blood_group) if blood_group else None
    return search_blood_banks_service(
        db=db,
        city=city or None,
        pin_code=pin_code or None,
        query=q or None,
        blood_group=bg,
        component=component or None,
        lat=lat,
        lon=lon,
        limit=limit,
    )


@router.post("/donors/register", status_code=201, dependencies=[Depends(rate_limit("donor_register", 15, 60))])
def register_donor(payload: DonorRegisterIn, db: Session = Depends(get_db), user: User = Depends(require_user)):
    bg = _normalize_group(payload.blood_group)
    masked = _mask_phone(payload.phone)
    phone_hash = hashlib.sha256(payload.phone.strip().encode("utf-8")).hexdigest()

    donor = db.scalar(select(BloodDonorProfile).where(BloodDonorProfile.user_id == user.id))
    if donor:
        donor.blood_group = bg
        donor.city = payload.city.strip() or "Indore"
        donor.preferred_areas = payload.preferred_areas
        donor.phone_masked = masked
        donor.phone_hash = phone_hash
        donor.available = payload.available
        donor.consent_granted = payload.consent_granted
        donor.consent_revoked_at = None if payload.consent_granted else datetime.now(timezone.utc).replace(tzinfo=None)
        donor.eligibility_ack = payload.eligibility_ack
        donor.last_donated_date = payload.last_donated_date.strip()
    else:
        donor = BloodDonorProfile(
            user_id=user.id,
            blood_group=bg,
            city=payload.city.strip() or "Indore",
            preferred_areas=payload.preferred_areas,
            phone_masked=masked,
            phone_hash=phone_hash,
            phone_verified=False,
            available=payload.available,
            consent_granted=payload.consent_granted,
            eligibility_ack=payload.eligibility_ack,
            last_donated_date=payload.last_donated_date.strip(),
        )
        db.add(donor)
    db.commit()
    db.refresh(donor)
    return {
        "donor": {
            "id": donor.id,
            "blood_group": donor.blood_group,
            "city": donor.city,
            "preferred_areas": donor.preferred_areas,
            "phone_masked": donor.phone_masked,
            "phone_verified": donor.phone_verified,
            "available": donor.available,
            "consent_granted": donor.consent_granted,
            "eligibility_note": "Final donor medical eligibility is always determined by qualified blood bank staff.",
        }
    }


@router.post("/donors/verify-phone")
def verify_donor_phone(payload: PhoneVerifyIn, db: Session = Depends(get_db), user: User = Depends(require_user)):
    donor = db.scalar(select(BloodDonorProfile).where(BloodDonorProfile.user_id == user.id))
    if not donor:
        raise HTTPException(status_code=404, detail="Donor profile not found")
    # Without an external SMS OTP gateway, accept 6-digit verification code for demo verification flow
    if len(payload.code.strip()) < 4:
        raise HTTPException(status_code=400, detail="Invalid verification code")
    donor.phone_verified = True
    db.commit()
    return {"phone_verified": True, "phone_masked": donor.phone_masked}


@router.get("/donors/me")
def get_my_donor_profile(db: Session = Depends(get_db), user: User = Depends(require_user)):
    donor = db.scalar(select(BloodDonorProfile).where(BloodDonorProfile.user_id == user.id))
    if not donor:
        return {"registered": False, "donor": None}
    return {
        "registered": True,
        "donor": {
            "id": donor.id,
            "blood_group": donor.blood_group,
            "city": donor.city,
            "preferred_areas": donor.preferred_areas,
            "phone_masked": donor.phone_masked,
            "phone_verified": donor.phone_verified,
            "available": donor.available,
            "consent_granted": donor.consent_granted,
        },
    }


@router.post("/donors/revoke")
def revoke_donor_consent(db: Session = Depends(get_db), user: User = Depends(require_user)):
    donor = db.scalar(select(BloodDonorProfile).where(BloodDonorProfile.user_id == user.id))
    if not donor:
        raise HTTPException(status_code=404, detail="Donor profile not found")
    donor.consent_granted = False
    donor.available = False
    donor.consent_revoked_at = datetime.now(timezone.utc).replace(tzinfo=None)
    db.commit()
    return {"consent_granted": False, "available": False}


@router.get("/donors/search", dependencies=[Depends(rate_limit("donor_search", 25, 60))])
def search_donors_privacy_safe(
    blood_group: str = Query(...),
    city: str = Query(default="Indore"),
    db: Session = Depends(get_db),
    user: User = Depends(require_user),
):
    """Privacy-safe donor discovery: returns only anonymized counts & consent-based assistance options (never phone numbers/addresses)."""
    bg = _normalize_group(blood_group)
    donors = db.scalars(
        select(BloodDonorProfile).where(
            BloodDonorProfile.blood_group == bg,
            func.lower(BloodDonorProfile.city) == city.strip().lower(),
            BloodDonorProfile.available == True,  # noqa: E712
            BloodDonorProfile.consent_granted == True,  # noqa: E712
            BloodDonorProfile.user_id != user.id,
        )
    ).all()
    areas = sorted({a for d in donors for a in (d.preferred_areas or [])})
    return {
        "blood_group": bg,
        "city": city,
        "matching_consented_donors": len(donors),
        "preferred_areas": areas,
        "privacy_notice": "Donor phone numbers and home addresses are never publicly exposed. Submit a Blood Request to notify consented donors voluntarily.",
        "eligibility_notice": "TRACE cannot guarantee that any donor is eligible or available; final screening is done by licensed blood centre staff.",
    }


@router.get("/requests")
def list_blood_requests(db: Session = Depends(get_db), user: User = Depends(require_user)):
    rows = db.scalars(
        select(BloodRequest).where(BloodRequest.user_id == user.id).order_by(BloodRequest.created_at.desc())
    ).all()
    return {"requests": [_serialize_request(r) for r in rows]}


@router.post("/requests", status_code=201, dependencies=[Depends(rate_limit("blood_request", 15, 60))])
def create_blood_request(payload: BloodRequestIn, db: Session = Depends(get_db), user: User = Depends(require_user)):
    if payload.idempotency_key:
        dup = db.scalar(
            select(BloodRequest).where(
                BloodRequest.user_id == user.id,
                BloodRequest.idempotency_key == payload.idempotency_key,
            )
        )
        if dup:
            return {"request": _serialize_request(dup), "duplicate_prevented": True}

    bg = _normalize_group(payload.blood_group)
    if payload.component not in VALID_COMPONENTS:
        raise HTTPException(status_code=400, detail=f"Invalid component. Allowed: {sorted(VALID_COMPONENTS)}")
    if payload.urgency not in VALID_URGENCY:
        raise HTTPException(status_code=400, detail=f"Invalid urgency. Allowed: {sorted(VALID_URGENCY)}")

    if payload.family_member_id is not None:
        fam = db.get(FamilyMember, payload.family_member_id)
        if fam is None or fam.user_id != user.id:
            raise HTTPException(status_code=404, detail="Family member not found")
        if not getattr(fam, "consent_granted", True):
            raise HTTPException(status_code=403, detail="Family member consent is currently revoked")

    banks = db.scalars(select(BloodBank).where(func.lower(BloodBank.city) == payload.city.strip().lower()).limit(3)).all()
    req = BloodRequest(
        user_id=user.id,
        family_member_id=payload.family_member_id,
        blood_group=bg,
        component=payload.component,
        city=payload.city.strip() or "Indore",
        hospital_name=payload.hospital_name.strip(),
        required_date=payload.required_date.strip(),
        urgency=payload.urgency,
        notes=payload.notes.strip(),
        status="submitted",
        contacted_banks=[{"id": b.id, "name": b.name, "phone": b.phone} for b in banks],
        idempotency_key=payload.idempotency_key,
    )
    db.add(req)
    db.commit()
    db.refresh(req)
    return {"request": _serialize_request(req), "duplicate_prevented": False}


@router.patch("/requests/{req_id}")
def update_blood_request(req_id: int, payload: BloodRequestPatch, db: Session = Depends(get_db), user: User = Depends(require_user)):
    req = db.get(BloodRequest, req_id)
    if req is None or req.user_id != user.id:
        raise HTTPException(status_code=404, detail="Blood request not found")
    data = payload.model_dump(exclude_none=True)
    if "status" in data and data["status"] not in VALID_REQ_STATUSES:
        raise HTTPException(status_code=400, detail="Invalid request status")
    for k, v in data.items():
        setattr(req, k, v.strip() if isinstance(v, str) else v)
    db.commit()
    db.refresh(req)
    return {"request": _serialize_request(req)}


@router.post("/requests/{req_id}/cancel")
def cancel_blood_request(req_id: int, db: Session = Depends(get_db), user: User = Depends(require_user)):
    req = db.get(BloodRequest, req_id)
    if req is None or req.user_id != user.id:
        raise HTTPException(status_code=404, detail="Blood request not found")
    req.status = "cancelled"
    db.commit()
    db.refresh(req)
    return {"request": _serialize_request(req)}


@router.post("/requests/{req_id}/respond")
def donor_respond_to_request(req_id: int, payload: DonorRespondIn, db: Session = Depends(get_db), user: User = Depends(require_user)):
    req = db.get(BloodRequest, req_id)
    if req is None:
        raise HTTPException(status_code=404, detail="Blood request not found")
    donor = db.scalar(select(BloodDonorProfile).where(BloodDonorProfile.user_id == user.id))
    if not donor or not donor.consent_granted:
        raise HTTPException(status_code=403, detail="Active consented donor registration required to respond")
    resp = BloodRequestResponse(
        request_id=req.id,
        donor_user_id=user.id,
        response_status=payload.response_status,
        note=payload.note.strip(),
    )
    db.add(resp)
    if payload.response_status == "interested" and req.status in ("submitted", "donor_assistance_requested", "verification_pending"):
        req.status = "response_received"
    db.commit()
    return {"recorded": True, "request_status": req.status}


@router.post("/abuse", status_code=201)
def report_blood_abuse(payload: AbuseReportIn, db: Session = Depends(get_db), user: User = Depends(require_user)):
    rep = BloodAbuseReport(
        reporter_user_id=user.id,
        target_type=payload.target_type.strip(),
        target_id=payload.target_id,
        reason=payload.reason.strip(),
        status="open",
    )
    db.add(rep)
    db.commit()
    db.refresh(rep)
    return {"report": {"id": rep.id, "status": rep.status}}
