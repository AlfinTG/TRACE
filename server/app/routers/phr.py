"""Personal Health Records (PHR) router extending Document Intelligence & Family Profiles."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import (
    DocumentAccessLog,
    FamilyMember,
    HealthProfile,
    MedicalDocument,
    MedicalHistoryEntry,
    User,
)
from ..security import require_user

router = APIRouter(prefix="/api/phr", tags=["phr"])

VALID_ENTRY_TYPES = {
    "condition",
    "allergy",
    "diagnosis",
    "prescription",
    "procedure",
    "hospitalisation",
    "test_result",
    "follow_up",
}
VALID_SOURCE_TYPES = {"user_entered", "ai_extracted", "clinician_confirmed"}


class HistoryIn(BaseModel):
    family_member_id: int | None = None
    document_id: int | None = None
    entry_type: str = Field(default="condition")
    title: str = Field(min_length=2, max_length=180)
    detail: str = Field(default="", max_length=2000)
    recorded_date: str = Field(default="", max_length=30)
    provider_name: str = Field(default="", max_length=160)
    source_type: str = Field(default="user_entered")
    verified_by_user: bool = True


class HistoryPatch(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=180)
    detail: str | None = Field(default=None, max_length=2000)
    recorded_date: str | None = Field(default=None, max_length=30)
    provider_name: str | None = Field(default=None, max_length=160)
    source_type: str | None = None
    verified_by_user: bool | None = None


def _check_family_access(db: Session, user: User, family_member_id: int | None) -> FamilyMember | None:
    if family_member_id is None:
        return None
    member = db.get(FamilyMember, family_member_id)
    if member is None or member.user_id != user.id:
        raise HTTPException(status_code=404, detail="Family member not found")
    if not getattr(member, "consent_granted", True):
        db.add(DocumentAccessLog(user_id=user.id, action="phr_blocked_revoked_consent", detail=f"member:{family_member_id}"))
        db.commit()
        raise HTTPException(
            status_code=403,
            detail="Access to this family member's health records is currently paused because consent was revoked.",
        )
    return member


def _serialize_history(h: MedicalHistoryEntry) -> dict:
    return {
        "id": h.id,
        "family_member_id": h.family_member_id,
        "document_id": h.document_id,
        "entry_type": h.entry_type,
        "title": h.title,
        "detail": h.detail,
        "recorded_date": h.recorded_date,
        "provider_name": h.provider_name,
        "source_type": h.source_type,
        "verified_by_user": h.verified_by_user,
        "created_at": h.created_at.isoformat() if h.created_at else None,
    }


@router.get("/records")
def get_phr_records(
    family_member_id: str = Query(default="all"),
    entry_type: str = Query(default=""),
    category: str = Query(default=""),
    q: str = Query(default=""),
    db: Session = Depends(get_db),
    user: User = Depends(require_user),
):
    target_member_id: int | None = None
    member_obj: FamilyMember | None = None
    if family_member_id not in ("all", "self", ""):
        try:
            target_member_id = int(family_member_id)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Invalid family_member_id") from exc
        member_obj = _check_family_access(db, user, target_member_id)

    # Documents from existing Document Intelligence
    doc_stmt = select(MedicalDocument).where(MedicalDocument.user_id == user.id)
    if family_member_id == "self":
        doc_stmt = doc_stmt.where(MedicalDocument.family_member_id.is_(None))
    elif target_member_id is not None:
        doc_stmt = doc_stmt.where(MedicalDocument.family_member_id == target_member_id)
    if category:
        doc_stmt = doc_stmt.where(MedicalDocument.category == category)
    docs = db.scalars(doc_stmt.order_by(MedicalDocument.created_at.desc())).all()

    # Filter out documents belonging to consent-revoked family members when viewing "all"
    revoked_ids = {
        m.id
        for m in db.scalars(select(FamilyMember).where(FamilyMember.user_id == user.id)).all()
        if not getattr(m, "consent_granted", True)
    }

    q_low = q.strip().lower()
    doc_items = []
    for d in docs:
        if d.family_member_id in revoked_ids:
            continue
        doc_summary = (d.extraction.summary if getattr(d, "extraction", None) else "") or ""
        provider = getattr(d, "provider_name", "") or ""
        if q_low and q_low not in (d.title or "").lower() and q_low not in doc_summary.lower() and q_low not in provider.lower():
            continue
        doc_items.append({
            "id": d.id,
            "title": d.title,
            "original_filename": d.original_filename,
            "category": d.category,
            "document_date": d.document_date,
            "hospital_name": provider,
            "provider_name": provider,
            "doctor_name": "",
            "summary": doc_summary,
            "processing_status": d.processing_status,
            "family_member_id": d.family_member_id,
            "created_at": d.created_at.isoformat() if d.created_at else None,
        })

    # Medical history entries
    hist_stmt = select(MedicalHistoryEntry).where(MedicalHistoryEntry.user_id == user.id)
    if family_member_id == "self":
        hist_stmt = hist_stmt.where(MedicalHistoryEntry.family_member_id.is_(None))
    elif target_member_id is not None:
        hist_stmt = hist_stmt.where(MedicalHistoryEntry.family_member_id == target_member_id)
    if entry_type:
        hist_stmt = hist_stmt.where(MedicalHistoryEntry.entry_type == entry_type)
    hist_rows = db.scalars(hist_stmt.order_by(MedicalHistoryEntry.created_at.desc())).all()

    history_items = []
    for h in hist_rows:
        if h.family_member_id in revoked_ids:
            continue
        if q_low and q_low not in h.title.lower() and q_low not in h.detail.lower():
            continue
        history_items.append(_serialize_history(h))

    # Profile summary
    if member_obj is not None:
        profile_summary = {
            "scope": "family_member",
            "full_name": member_obj.full_name,
            "relation": member_obj.relation,
            "age": member_obj.age,
            "blood_group": getattr(member_obj, "blood_group", "") or "",
            "allergies": getattr(member_obj, "allergies", "") or "",
            "conditions": member_obj.conditions or "",
            "is_minor": bool(getattr(member_obj, "is_minor", False)),
        }
    else:
        prof = db.get(HealthProfile, user.id)
        profile_summary = {
            "scope": "self",
            "full_name": (prof.full_name if prof and prof.full_name else user.name),
            "relation": "Self",
            "age": prof.age if prof else None,
            "blood_group": prof.blood_group if prof else "",
            "allergies": prof.allergies if prof else "",
            "conditions": prof.conditions if prof else "",
            "is_minor": False,
        }

    logs = db.scalars(
        select(DocumentAccessLog)
        .where(DocumentAccessLog.user_id == user.id)
        .order_by(DocumentAccessLog.created_at.desc())
        .limit(12)
    ).all()

    return {
        "profile_summary": profile_summary,
        "documents": doc_items,
        "history": history_items,
        "access_logs": [
            {
                "id": l.id,
                "action": l.action,
                "detail": l.detail,
                "created_at": l.created_at.isoformat() if l.created_at else None,
            }
            for l in logs
        ],
    }


@router.post("/history", status_code=201)
def add_history_entry(payload: HistoryIn, db: Session = Depends(get_db), user: User = Depends(require_user)):
    if payload.entry_type not in VALID_ENTRY_TYPES:
        raise HTTPException(status_code=400, detail=f"Invalid entry_type. Allowed: {sorted(VALID_ENTRY_TYPES)}")
    if payload.source_type not in VALID_SOURCE_TYPES:
        raise HTTPException(status_code=400, detail=f"Invalid source_type. Allowed: {sorted(VALID_SOURCE_TYPES)}")
    _check_family_access(db, user, payload.family_member_id)

    if payload.document_id is not None:
        doc = db.get(MedicalDocument, payload.document_id)
        if doc is None or doc.user_id != user.id:
            raise HTTPException(status_code=404, detail="Referenced document not found")

    entry = MedicalHistoryEntry(
        user_id=user.id,
        family_member_id=payload.family_member_id,
        document_id=payload.document_id,
        entry_type=payload.entry_type,
        title=payload.title.strip(),
        detail=payload.detail.strip(),
        recorded_date=payload.recorded_date.strip(),
        provider_name=payload.provider_name.strip(),
        source_type=payload.source_type,
        verified_by_user=payload.verified_by_user,
    )
    db.add(entry)
    db.add(DocumentAccessLog(user_id=user.id, action="phr_history_added", detail=f"type:{payload.entry_type}"))
    db.commit()
    db.refresh(entry)
    return {"entry": _serialize_history(entry)}


@router.patch("/history/{entry_id}")
def update_history_entry(entry_id: int, payload: HistoryPatch, db: Session = Depends(get_db), user: User = Depends(require_user)):
    entry = db.get(MedicalHistoryEntry, entry_id)
    if entry is None or entry.user_id != user.id:
        raise HTTPException(status_code=404, detail="History entry not found")
    _check_family_access(db, user, entry.family_member_id)
    data = payload.model_dump(exclude_none=True)
    if "source_type" in data and data["source_type"] not in VALID_SOURCE_TYPES:
        raise HTTPException(status_code=400, detail="Invalid source_type")
    for k, v in data.items():
        setattr(entry, k, v.strip() if isinstance(v, str) else v)
    db.commit()
    db.refresh(entry)
    return {"entry": _serialize_history(entry)}


@router.delete("/history/{entry_id}")
def delete_history_entry(entry_id: int, db: Session = Depends(get_db), user: User = Depends(require_user)):
    entry = db.get(MedicalHistoryEntry, entry_id)
    if entry is None or entry.user_id != user.id:
        raise HTTPException(status_code=404, detail="History entry not found")
    db.delete(entry)
    db.add(DocumentAccessLog(user_id=user.id, action="phr_history_deleted", detail=f"entry:{entry_id}"))
    db.commit()
    return {"deleted": True}
