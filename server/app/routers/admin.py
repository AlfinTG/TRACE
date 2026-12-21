"""Admin routes. All routes need an admin session."""
from __future__ import annotations

from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
import re

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

import ai

from ..database import get_db
from ..models import (
    AdminAuditLog,
    AssistantFeedback,
    BillCheckLog,
    BloodAbuseReport,
    BloodBank,
    BloodDonorProfile,
    BloodRequest,
    CarePlan,
    EstimateLog,
    Facility,
    PriceEntry,
    QuestionImportLog,
    QuestionLibraryEntry,
    QuestionLibraryVersion,
    QuestionQueryTelemetry,
    TriageLog,
    User,
)
from ..security import require_admin
from ..services.question_intelligence import (
    commit_import_entries,
    create_library_version,
    interpret_query,
    parse_import_file,
    preview_import_entries,
    rollback_library_version,
)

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


def _record_audit(
    db: Session,
    admin: User,
    table: str,
    record_id: str | int,
    operation: str,
    prev: dict | None = None,
    curr: dict | None = None,
) -> None:
    db.add(
        AdminAuditLog(
            admin_user_id=admin.id,
            admin_email=admin.email,
            modified_table=table,
            record_id=str(record_id),
            operation=operation,
            previous_value=prev,
            new_value=curr,
        )
    )


@router.post("/facilities", status_code=201)
def admin_create_facility(payload: FacilityIn, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    data = payload.model_dump()
    _validate_facility(data)
    fac = Facility(**data)
    db.add(fac)
    db.flush()
    _record_audit(db, admin, "facilities", fac.id, "create", None, {"name": fac.name, "city": fac.city})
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
    prev = {k: getattr(fac, k) for k in data.keys() if hasattr(fac, k)}
    for key, value in data.items():
        if value is not None:
            setattr(fac, key, value)
    _record_audit(db, admin, "facilities", fac.id, "update", prev, data)
    db.commit()
    db.refresh(fac)
    return {"facility": _facility_admin(fac)}


@router.delete("/facilities/{facility_id}")
def admin_delete_facility(facility_id: int, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    fac = db.get(Facility, facility_id)
    if fac is None:
        raise HTTPException(status_code=404, detail="Hospital not found.")
    prev = {"name": fac.name, "city": fac.city}
    db.delete(fac)
    _record_audit(db, admin, "facilities", facility_id, "delete", prev, None)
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
        db.flush()
        _record_audit(db, admin, "price_entries", entry.id, "create", None, {"treatment": payload.treatment_id, "price": payload.price})
    else:
        prev = {"price": entry.price, "basis": entry.basis}
        entry.price = payload.price
        entry.basis = payload.basis
        _record_audit(db, admin, "price_entries", entry.id, "update", prev, {"price": payload.price, "basis": payload.basis})
    db.commit()
    db.refresh(fac)
    return {"facility": _facility_admin(fac)}


@router.put("/prices/{price_id}")
def admin_update_price(price_id: int, payload: PricePatch, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    entry = db.get(PriceEntry, price_id)
    if entry is None:
        raise HTTPException(status_code=404, detail="Price entry not found.")
    prev = {"price": entry.price, "basis": entry.basis}
    if payload.price is not None:
        entry.price = payload.price
    if payload.basis is not None:
        entry.basis = payload.basis
    _record_audit(db, admin, "price_entries", entry.id, "update", prev, {"price": entry.price, "basis": entry.basis})
    db.commit()
    fac = db.get(Facility, entry.facility_id)
    return {"facility": _facility_admin(fac)}


@router.delete("/prices/{price_id}")
def admin_delete_price(price_id: int, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    entry = db.get(PriceEntry, price_id)
    if entry is None:
        raise HTTPException(status_code=404, detail="Price entry not found.")
    facility_id = entry.facility_id
    prev = {"treatment": entry.treatment_slug, "price": entry.price}
    db.delete(entry)
    _record_audit(db, admin, "price_entries", price_id, "delete", prev, None)
    db.commit()
    fac = db.get(Facility, facility_id)
    return {"facility": _facility_admin(fac)}


@router.get("/users")
def admin_users(db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    users = list(db.scalars(select(User).order_by(User.created_at.desc())))
    return {
        "users": [
            {"id": u.id, "name": u.name, "email": u.email, "role": u.role, "created_at": u.created_at.isoformat() if u.created_at else None}
            for u in users
        ],
        "count": len(users),
    }


@router.get("/treatments")
def admin_treatments(admin: User = Depends(require_admin)):
    return {"treatments": ai.cost_model.load_treatments()}


@router.get("/feedback")
def admin_feedback(db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    rows = list(db.scalars(select(AssistantFeedback).order_by(AssistantFeedback.created_at.desc()).limit(100)))
    up_count = sum(1 for r in rows if r.vote == "up")
    down_count = sum(1 for r in rows if r.vote == "down")
    return {
        "summary": {"total": len(rows), "up": up_count, "down": down_count},
        "items": [
            {
                "id": r.id,
                "question": r.question,
                "vote": r.vote,
                "comment": r.comment,
                "model_version": r.model_version,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in rows
        ],
    }


@router.get("/audit-logs")
def admin_audit_logs(db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    rows = list(db.scalars(select(AdminAuditLog).order_by(AdminAuditLog.created_at.desc()).limit(100)))
    return {
        "items": [
            {
                "id": r.id,
                "admin_email": r.admin_email,
                "modified_table": r.modified_table,
                "record_id": r.record_id,
                "operation": r.operation,
                "previous_value": r.previous_value,
                "new_value": r.new_value,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in rows
        ],
        "count": len(rows),
    }


@router.get("/analytics")
def admin_analytics(db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    estimates = list(db.scalars(select(EstimateLog)))
    triage_rows = list(db.scalars(select(TriageLog)))
    feedback_rows = list(db.scalars(select(AssistantFeedback)))

    def _redact_pii(text: str) -> str:
        text = re.sub(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", "[email]", text or "")
        text = re.sub(r"\b(?:\+?\d[\d\s-]{7,}\d)\b", "[phone]", text)
        return text[:160]

    band_widths = [((e.high - e.low) / e.mid * 100.0) for e in estimates if e.mid and e.mid > 0]
    avg_band_width = round(sum(band_widths) / len(band_widths), 1) if band_widths else 0.0
    low_conf_queries = [_redact_pii(t.query) for t in triage_rows if not t.emergency and (t.confidence or 0) < 0.32][:10]
    negative_feedback = [
        {"id": f.id, "question": _redact_pii(f.question), "comment": _redact_pii(f.comment), "created_at": f.created_at.isoformat() if f.created_at else None}
        for f in feedback_rows
        if f.vote == "down"
    ]
    return {
        "popular_treatments": [{"treatment_id": k, "count": v} for k, v in Counter(e.treatment_slug for e in estimates).most_common(8)],
        "popular_cities": [{"city": k, "count": v} for k, v in Counter(t.city for t in triage_rows).most_common()],
        "low_confidence_queries": low_conf_queries,
        "negative_feedback_count": len(negative_feedback),
        "negative_feedback": negative_feedback[:20],
        "average_estimate_band_width_percent": avg_band_width,
    }


# ---------------------------------------------------------------------------
# Admin Question Intelligence Management
# ---------------------------------------------------------------------------

class QuestionEntryIn(BaseModel):
    category: str = Field(min_length=2, max_length=120)
    intent: str = Field(min_length=2, max_length=60)
    sub_intent: str = ""
    question_text: str = Field(min_length=5, max_length=600)
    language: str = "en"
    variations: list[str] = Field(default_factory=list)
    entities: list[str] = Field(default_factory=list)
    required_info: list[str] = Field(default_factory=list)
    optional_info: list[str] = Field(default_factory=list)
    follow_up_strategy: str = ""
    expected_outcome: str = ""
    capability: str = "guided_navigation"
    safety_note: str = ""
    enabled: bool = True


class QuestionEntryPatch(BaseModel):
    category: str | None = None
    intent: str | None = None
    sub_intent: str | None = None
    question_text: str | None = None
    language: str | None = None
    variations: list[str] | None = None
    follow_up_strategy: str | None = None
    capability: str | None = None
    enabled: bool | None = None


class ImportCommitIn(BaseModel):
    filename: str = "upload.json"
    file_format: str = "json"
    entries: list[dict]
    skipped_duplicates: int = 0
    error_count: int = 0


class QuestionTestIn(BaseModel):
    query: str = Field(min_length=2, max_length=600)


def _serialize_question(r: QuestionLibraryEntry) -> dict:
    return {
        "id": r.id,
        "question_id": r.question_id,
        "category": r.category,
        "intent": r.intent,
        "sub_intent": r.sub_intent,
        "question_text": r.question_text,
        "language": r.language,
        "variations": r.variations or [],
        "entities": r.entities or [],
        "required_info": r.required_info or [],
        "optional_info": r.optional_info or [],
        "follow_up_strategy": r.follow_up_strategy,
        "expected_outcome": r.expected_outcome,
        "capability": r.capability,
        "safety_note": r.safety_note,
        "enabled": r.enabled,
        "version_number": r.version_number,
    }


@router.get("/question-library")
def admin_list_questions(
    q: str = "",
    category: str = "",
    intent: str = "",
    language: str = "",
    enabled: str = "",
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    rows = db.query(QuestionLibraryEntry).order_by(QuestionLibraryEntry.id.asc()).all()
    categories = sorted({r.category for r in rows})
    intents = sorted({r.intent for r in rows})

    filtered = []
    q_low = q.strip().lower()
    for r in rows:
        if category and r.category != category:
            continue
        if intent and r.intent != intent:
            continue
        if language and r.language != language:
            continue
        if enabled == "true" and not r.enabled:
            continue
        if enabled == "false" and r.enabled:
            continue
        if q_low and q_low not in r.question_text.lower() and q_low not in r.question_id.lower() and not any(q_low in v.lower() for v in (r.variations or [])):
            continue
        filtered.append(_serialize_question(r))

    return {
        "items": filtered,
        "total": len(rows),
        "filtered_count": len(filtered),
        "categories": categories,
        "intents": intents,
    }


@router.post("/question-library", status_code=201)
def admin_create_question(payload: QuestionEntryIn, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    dup = db.query(QuestionLibraryEntry).filter(func.lower(QuestionLibraryEntry.question_text) == payload.question_text.strip().lower()).first()
    if dup:
        raise HTTPException(status_code=409, detail=f"Duplicate of existing question {dup.question_id}")
    count = db.scalar(select(func.count(QuestionLibraryEntry.id))) or 0
    num = count + 1
    qid = f"Q{num:03d}"
    while db.query(QuestionLibraryEntry).filter(QuestionLibraryEntry.question_id == qid).first():
        num += 1
        qid = f"Q{num:03d}"
    entry = QuestionLibraryEntry(question_id=qid, **payload.model_dump())
    db.add(entry)
    db.commit()
    db.refresh(entry)
    create_library_version(db, f"Added {qid}", admin.id)
    return _serialize_question(entry)


@router.patch("/question-library/{entry_id}")
def admin_update_question(entry_id: int, payload: QuestionEntryPatch, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    entry = db.get(QuestionLibraryEntry, entry_id)
    if not entry:
        raise HTTPException(status_code=404, detail="Question entry not found")
    for k, v in payload.model_dump(exclude_none=True).items():
        setattr(entry, k, v)
    db.commit()
    db.refresh(entry)
    return _serialize_question(entry)


@router.post("/question-library/upload-preview")
async def admin_upload_preview(file: UploadFile = File(...), db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    content = await file.read()
    if len(content) > 5 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="File exceeds 5 MB limit")
    try:
        raw_entries = parse_import_file(file.filename or "upload.json", content)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    preview = preview_import_entries(raw_entries, db)
    return {
        "filename": file.filename or "upload",
        "file_format": Path(file.filename or ".json").suffix.lstrip(".").lower() or "json",
        **preview,
    }


@router.post("/question-library/upload-commit")
def admin_upload_commit(payload: ImportCommitIn, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    res = commit_import_entries(
        db=db,
        valid_entries=payload.entries,
        filename=payload.filename,
        file_format=payload.file_format,
        skipped_duplicates=payload.skipped_duplicates,
        error_count=payload.error_count,
        user_id=admin.id,
    )
    return res


@router.get("/question-library/versions")
def admin_library_versions(db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    vers = db.query(QuestionLibraryVersion).order_by(QuestionLibraryVersion.version_number.desc()).limit(25).all()
    imports = db.query(QuestionImportLog).order_by(QuestionImportLog.id.desc()).limit(25).all()
    return {
        "versions": [
            {
                "version_number": v.version_number,
                "note": v.note,
                "entry_count": v.entry_count,
                "created_at": v.created_at.isoformat() if v.created_at else None,
            }
            for v in vers
        ],
        "imports": [
            {
                "id": im.id,
                "filename": im.filename,
                "file_format": im.file_format,
                "added_count": im.added_count,
                "skipped_duplicates": im.skipped_duplicates,
                "error_count": im.error_count,
                "created_at": im.created_at.isoformat() if im.created_at else None,
            }
            for im in imports
        ],
    }


@router.post("/question-library/rollback/{version_number}")
def admin_rollback_library(version_number: int, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    try:
        new_ver = rollback_library_version(db, version_number, admin.id)
        return {"rolled_back_to": version_number, "new_version": new_ver.version_number, "entry_count": new_ver.entry_count}
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/question-library/test")
def admin_test_question(payload: QuestionTestIn, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    return interpret_query(payload.query, db, surface="admin_test", log_telemetry=False)


@router.get("/question-library/telemetry")
def admin_question_telemetry(db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    rows = db.query(QuestionQueryTelemetry).order_by(QuestionQueryTelemetry.count.desc()).limit(50).all()
    unrecognized = [r for r in rows if not r.was_recognized][:15]
    return {
        "top_queries": [
            {
                "query": r.normalized_query,
                "surface": r.surface,
                "matched_question_id": r.matched_question_id,
                "matched_intent": r.matched_intent,
                "similarity_score": r.similarity_score,
                "was_recognized": r.was_recognized,
                "count": r.count,
            }
            for r in rows[:20]
        ],
        "unrecognized": [
            {"query": r.normalized_query, "surface": r.surface, "count": r.count, "score": r.similarity_score}
            for r in unrecognized
        ],
    }


# ---------------------------------------------------------------------------
# Admin Blood Bank & Donor Oversight
# ---------------------------------------------------------------------------

class AdminBloodBankPatch(BaseModel):
    phone: str | None = None
    operating_hours: str | None = None
    verification_status: str | None = None
    source_name: str | None = None
    is_active: bool | None = None


class AdminBloodReqPatch(BaseModel):
    status: str


class AdminAbusePatch(BaseModel):
    status: str


@router.get("/blood/overview")
def admin_blood_overview(db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    banks = db.scalars(select(BloodBank).order_by(BloodBank.id.asc())).all()
    requests = db.scalars(select(BloodRequest).order_by(BloodRequest.created_at.desc()).limit(30)).all()
    donors = db.scalars(select(BloodDonorProfile)).all()
    abuses = db.scalars(select(BloodAbuseReport).order_by(BloodAbuseReport.created_at.desc()).limit(30)).all()
    return {
        "blood_banks": [
            {
                "id": b.id,
                "name": b.name,
                "city": b.city,
                "area": b.area,
                "pin_code": b.pin_code,
                "phone": b.phone,
                "operating_hours": b.operating_hours,
                "verification_status": b.verification_status,
                "source_name": b.source_name,
                "is_active": b.is_active,
                "last_verified_at": b.last_verified_at.isoformat() if b.last_verified_at else None,
            }
            for b in banks
        ],
        "blood_requests": [
            {
                "id": r.id,
                "blood_group": r.blood_group,
                "component": r.component,
                "city": r.city,
                "urgency": r.urgency,
                "status": r.status,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in requests
        ],
        "donor_stats": {
            "total_donors": len(donors),
            "consented_donors": sum(1 for d in donors if d.consent_granted),
            "phone_verified": sum(1 for d in donors if d.phone_verified),
        },
        "abuse_reports": [
            {
                "id": a.id,
                "target_type": a.target_type,
                "target_id": a.target_id,
                "reason": a.reason,
                "status": a.status,
                "created_at": a.created_at.isoformat() if a.created_at else None,
            }
            for a in abuses
        ],
    }


@router.patch("/blood/banks/{bank_id}")
def admin_update_blood_bank(bank_id: int, payload: AdminBloodBankPatch, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    bank = db.get(BloodBank, bank_id)
    if not bank:
        raise HTTPException(status_code=404, detail="Blood bank not found")
    for k, v in payload.model_dump(exclude_none=True).items():
        setattr(bank, k, v.strip() if isinstance(v, str) else v)
    bank.last_verified_at = datetime.now(timezone.utc).replace(tzinfo=None)
    db.add(AdminAuditLog(admin_user_id=admin.id, admin_email=admin.email, modified_table="blood_banks", record_id=str(bank_id), operation="UPDATE", new_value=str(payload.verification_status or "")))
    db.commit()
    db.refresh(bank)
    return {"id": bank.id, "verification_status": bank.verification_status, "phone": bank.phone}


@router.patch("/blood/requests/{req_id}")
def admin_update_blood_request(req_id: int, payload: AdminBloodReqPatch, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    req = db.get(BloodRequest, req_id)
    if not req:
        raise HTTPException(status_code=404, detail="Blood request not found")
    req.status = payload.status
    db.commit()
    return {"id": req.id, "status": req.status}


@router.patch("/blood/abuse/{rep_id}")
def admin_update_abuse_report(rep_id: int, payload: AdminAbusePatch, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    rep = db.get(BloodAbuseReport, rep_id)
    if not rep:
        raise HTTPException(status_code=404, detail="Abuse report not found")
    rep.status = payload.status
    db.commit()
    return {"id": rep.id, "status": rep.status}
