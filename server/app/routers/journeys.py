"""Treatment Journey Tracker routes (journeys, milestones, appointments, expenses, documents)."""
from __future__ import annotations

import base64
import secrets
from datetime import date, datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

import ai

from ..config import ROOT_DIR
from ..database import get_db
from ..models import (
    CarePlan,
    Facility,
    JourneyAppointment,
    JourneyDocument,
    JourneyExpense,
    JourneyMilestone,
    TreatmentJourney,
    User,
)
from ..security import require_user

router = APIRouter(prefix="/api/journeys", tags=["journeys"])

JOURNEY_STATUSES = {"planned", "ongoing", "completed", "paused", "cancelled"}
MILESTONE_STATUSES = {"upcoming", "in_progress", "completed", "skipped", "cancelled"}
MILESTONE_CATEGORIES = {
    "initial_consultation",
    "diagnostic_tests",
    "blood_tests_scans",
    "specialist_consultation",
    "treatment_procedure",
    "hospital_admission",
    "surgery",
    "medication",
    "follow_up_consultation",
    "recovery_rehab",
}
APPOINTMENT_STATUSES = {"scheduled", "completed", "cancelled", "rescheduled"}
EXPENSE_CATEGORIES = {
    "consultation_fees",
    "diagnostic_tests",
    "medicines",
    "hospitalisation",
    "surgery_procedures",
    "medical_equipment",
    "follow_up_consultations",
    "other",
}
DOCUMENT_TYPES = {
    "prescription",
    "blood_test_report",
    "mri_ct_scan",
    "xray_report",
    "discharge_summary",
    "medical_bill",
    "doctor_recommendation",
    "other",
}

UPLOAD_ROOT = ROOT_DIR / "server" / "uploads" / "journeys"
ALLOWED_EXTENSIONS = {".txt", ".csv", ".json", ".pdf", ".png", ".jpg", ".jpeg"}
MAX_UPLOAD_BYTES = 2 * 1024 * 1024  # 2 MB


class JourneyIn(BaseModel):
    title: str = Field(min_length=2, max_length=160)
    condition: str = Field(default="", max_length=120)
    treatment_slug: str = Field(default="", max_length=80)
    hospital_id: int | None = None
    hospital_name: str = Field(default="", max_length=160)
    doctor_name: str = Field(default="", max_length=120)
    care_plan_id: int | None = None
    description: str = Field(default="", max_length=2000)
    start_date: date | None = None
    expected_end_date: date | None = None
    status: str = "planned"


class JourneyPatch(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=160)
    condition: str | None = Field(default=None, max_length=120)
    treatment_slug: str | None = Field(default=None, max_length=80)
    hospital_id: int | None = None
    hospital_name: str | None = Field(default=None, max_length=160)
    doctor_name: str | None = Field(default=None, max_length=120)
    care_plan_id: int | None = None
    description: str | None = Field(default=None, max_length=2000)
    start_date: date | None = None
    expected_end_date: date | None = None
    status: str | None = None


class StatusPatch(BaseModel):
    status: str


class MilestoneIn(BaseModel):
    title: str = Field(min_length=2, max_length=180)
    description: str = Field(default="", max_length=1500)
    category: str = "initial_consultation"
    scheduled_date: date | None = None
    status: str = "upcoming"
    notes: str = Field(default="", max_length=1500)


class MilestonePatch(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=180)
    description: str | None = Field(default=None, max_length=1500)
    category: str | None = None
    scheduled_date: date | None = None
    status: str | None = None
    notes: str | None = Field(default=None, max_length=1500)


class AppointmentIn(BaseModel):
    doctor_name: str = Field(min_length=2, max_length=120)
    hospital_name: str = Field(default="", max_length=160)
    appointment_date: date
    appointment_time: str = Field(default="", max_length=20)
    appointment_type: str = Field(default="consultation", max_length=60)
    notes: str = Field(default="", max_length=1500)
    status: str = "scheduled"


class AppointmentPatch(BaseModel):
    doctor_name: str | None = Field(default=None, min_length=2, max_length=120)
    hospital_name: str | None = Field(default=None, max_length=160)
    appointment_date: date | None = None
    appointment_time: str | None = Field(default=None, max_length=20)
    appointment_type: str | None = Field(default=None, max_length=60)
    notes: str | None = Field(default=None, max_length=1500)
    status: str | None = None


class ExpenseIn(BaseModel):
    milestone_id: int | None = None
    title: str = Field(min_length=1, max_length=180)
    category: str = "other"
    amount: int = Field(gt=0)
    expense_date: date | None = None
    description: str = Field(default="", max_length=1500)


class ExpensePatch(BaseModel):
    milestone_id: int | None = None
    title: str | None = Field(default=None, min_length=1, max_length=180)
    category: str | None = None
    amount: int | None = Field(default=None, gt=0)
    expense_date: date | None = None
    description: str | None = Field(default=None, max_length=1500)


class DocumentLinkIn(BaseModel):
    milestone_id: int | None = None
    title: str = Field(min_length=1, max_length=180)
    document_type: str = "other"
    document_reference: str = Field(min_length=1, max_length=260)


class DocumentUploadIn(BaseModel):
    milestone_id: int | None = None
    title: str = Field(min_length=1, max_length=180)
    document_type: str = "other"
    file_name: str = Field(min_length=1, max_length=180)
    mime_type: str = Field(default="text/plain", max_length=100)
    content_base64: str = Field(min_length=1, max_length=3_000_000)


def _get_journey(db: Session, journey_id: int, user: User) -> TreatmentJourney:
    journey = db.get(TreatmentJourney, journey_id)
    if journey is None or journey.user_id != user.id:
        raise HTTPException(status_code=404, detail="Treatment journey not found.")
    return journey


def _validate_choice(value: str, allowed: set[str], label: str) -> str:
    clean = value.strip().lower()
    if clean not in allowed:
        raise HTTPException(status_code=422, detail=f"Invalid {label}.")
    return clean


def _compute_estimate_for_journey(journey: TreatmentJourney, db: Session) -> dict | None:
    slug = journey.treatment_slug.strip()
    if not slug and journey.care_plan_id:
        plan = db.get(CarePlan, journey.care_plan_id)
        if plan and plan.user_id == journey.user_id:
            slug = plan.treatment_slug
    if not slug:
        return None
    city = "Indore"
    fac_type = "private"
    if journey.hospital_id:
        fac = db.get(Facility, journey.hospital_id)
        if fac:
            city = fac.city
            fac_type = fac.type
    try:
        est = ai.estimate_cost(slug, city, fac_type, "semi_private")
        return {
            "treatment_slug": slug,
            "city": city,
            "low": est["low"],
            "mid": est["mid"],
            "high": est["high"],
            "disclaimer": "Indicative estimate only — not a guaranteed final bill.",
        }
    except ValueError:
        return None


def _serialize_milestone(m: JourneyMilestone) -> dict:
    return {
        "id": m.id,
        "journey_id": m.journey_id,
        "title": m.title,
        "description": m.description,
        "category": m.category,
        "scheduled_date": m.scheduled_date.isoformat() if m.scheduled_date else None,
        "completed_at": m.completed_at.isoformat() if m.completed_at else None,
        "status": m.status,
        "notes": m.notes,
        "created_at": m.created_at.isoformat() if m.created_at else None,
        "updated_at": m.updated_at.isoformat() if m.updated_at else None,
    }


def _serialize_appointment(a: JourneyAppointment) -> dict:
    return {
        "id": a.id,
        "journey_id": a.journey_id,
        "doctor_name": a.doctor_name,
        "hospital_name": a.hospital_name,
        "appointment_date": a.appointment_date.isoformat(),
        "appointment_time": a.appointment_time,
        "appointment_type": a.appointment_type,
        "notes": a.notes,
        "status": a.status,
        "created_at": a.created_at.isoformat() if a.created_at else None,
    }


def _serialize_expense(e: JourneyExpense) -> dict:
    return {
        "id": e.id,
        "journey_id": e.journey_id,
        "milestone_id": e.milestone_id,
        "title": e.title,
        "category": e.category,
        "amount": e.amount,
        "expense_date": e.expense_date.isoformat(),
        "description": e.description,
        "created_at": e.created_at.isoformat() if e.created_at else None,
    }


def _serialize_document(d: JourneyDocument) -> dict:
    return {
        "id": d.id,
        "journey_id": d.journey_id,
        "milestone_id": d.milestone_id,
        "title": d.title,
        "document_type": d.document_type,
        "document_reference": d.document_reference,
        "file_name": d.file_name,
        "mime_type": d.mime_type,
        "file_size": d.file_size,
        "is_uploaded_file": bool(d.file_name),
        "created_at": d.created_at.isoformat() if d.created_at else None,
    }


def _expense_summary(journey: TreatmentJourney, db: Session) -> dict:
    expenses = sorted(journey.expenses, key=lambda x: (x.expense_date, x.id), reverse=True)
    total_actual = sum(x.amount for x in expenses)
    by_category: dict[str, int] = {}
    for x in expenses:
        by_category[x.category] = by_category.get(x.category, 0) + x.amount
    estimate = _compute_estimate_for_journey(journey, db)
    diff_from_mid = (total_actual - estimate["mid"]) if estimate else None
    return {
        "total_actual": total_actual,
        "count": len(expenses),
        "by_category": [{"category": k, "amount": v} for k, v in sorted(by_category.items(), key=lambda kv: -kv[1])],
        "estimate": estimate,
        "difference_from_mid": diff_from_mid,
    }


def _serialize_journey(journey: TreatmentJourney, db: Session, include_children: bool = False) -> dict:
    milestones = sorted(journey.milestones, key=lambda m: (m.scheduled_date or date.max, m.id))
    active_ms = [m for m in milestones if m.status not in ("skipped", "cancelled")]
    completed_ms = [m for m in active_ms if m.status == "completed"]
    upcoming_ms = [m for m in milestones if m.status in ("upcoming", "in_progress")]
    progress_pct = int(round(len(completed_ms) / len(active_ms) * 100)) if active_ms else 0

    appointments = sorted(journey.appointments, key=lambda a: (a.appointment_date, a.appointment_time, a.id))
    upcoming_appts = [a for a in appointments if a.status in ("scheduled", "rescheduled") and a.appointment_date >= date.today()]
    exp_summary = _expense_summary(journey, db)

    out = {
        "id": journey.id,
        "title": journey.title,
        "condition": journey.condition,
        "treatment_slug": journey.treatment_slug,
        "hospital_id": journey.hospital_id,
        "hospital_name": journey.hospital_name,
        "doctor_name": journey.doctor_name,
        "care_plan_id": journey.care_plan_id,
        "description": journey.description,
        "start_date": journey.start_date.isoformat() if journey.start_date else None,
        "expected_end_date": journey.expected_end_date.isoformat() if journey.expected_end_date else None,
        "status": journey.status,
        "progress_percent": progress_pct,
        "milestones_completed": len(completed_ms),
        "milestones_total": len(active_ms),
        "next_milestone": _serialize_milestone(upcoming_ms[0]) if upcoming_ms else None,
        "upcoming_appointments_count": len(upcoming_appts),
        "total_expenses": exp_summary["total_actual"],
        "created_at": journey.created_at.isoformat() if journey.created_at else None,
        "updated_at": journey.updated_at.isoformat() if journey.updated_at else None,
    }
    if include_children:
        out["milestones"] = [_serialize_milestone(m) for m in milestones]
        out["appointments"] = [_serialize_appointment(a) for a in appointments]
        out["expenses"] = [_serialize_expense(e) for e in sorted(journey.expenses, key=lambda x: (x.expense_date, x.id), reverse=True)]
        out["expense_summary"] = exp_summary
        out["documents"] = [_serialize_document(d) for d in sorted(journey.documents, key=lambda x: x.id, reverse=True)]
    return out


# ---------------------------------------------------------------------------
# Journeys CRUD
# ---------------------------------------------------------------------------

@router.get("")
def list_journeys(db: Session = Depends(get_db), user: User = Depends(require_user)):
    rows = list(
        db.scalars(select(TreatmentJourney).where(TreatmentJourney.user_id == user.id).order_by(TreatmentJourney.created_at.desc()))
    )
    return {"journeys": [_serialize_journey(j, db) for j in rows]}


@router.post("", status_code=status.HTTP_201_CREATED)
def create_journey(payload: JourneyIn, db: Session = Depends(get_db), user: User = Depends(require_user)):
    status_val = _validate_choice(payload.status, JOURNEY_STATUSES, "journey status")
    hospital_name = payload.hospital_name.strip()
    if payload.hospital_id is not None:
        fac = db.get(Facility, payload.hospital_id)
        if fac is None:
            raise HTTPException(status_code=404, detail="Hospital not found.")
        if not hospital_name:
            hospital_name = fac.name
    if payload.care_plan_id is not None:
        plan = db.get(CarePlan, payload.care_plan_id)
        if plan is None or plan.user_id != user.id:
            raise HTTPException(status_code=404, detail="Care plan not found.")

    journey = TreatmentJourney(
        user_id=user.id,
        title=payload.title.strip(),
        condition=payload.condition.strip(),
        treatment_slug=payload.treatment_slug.strip(),
        hospital_id=payload.hospital_id,
        hospital_name=hospital_name,
        doctor_name=payload.doctor_name.strip(),
        care_plan_id=payload.care_plan_id,
        description=payload.description.strip(),
        start_date=payload.start_date or date.today(),
        expected_end_date=payload.expected_end_date,
        status=status_val,
    )
    db.add(journey)
    db.commit()
    db.refresh(journey)
    return _serialize_journey(journey, db, include_children=True)


@router.get("/{journey_id}")
def get_journey(journey_id: int, db: Session = Depends(get_db), user: User = Depends(require_user)):
    journey = _get_journey(db, journey_id, user)
    return _serialize_journey(journey, db, include_children=True)


@router.patch("/{journey_id}")
def update_journey(journey_id: int, payload: JourneyPatch, db: Session = Depends(get_db), user: User = Depends(require_user)):
    journey = _get_journey(db, journey_id, user)
    if payload.title is not None:
        journey.title = payload.title.strip()
    if payload.condition is not None:
        journey.condition = payload.condition.strip()
    if payload.treatment_slug is not None:
        journey.treatment_slug = payload.treatment_slug.strip()
    if payload.hospital_id is not None:
        fac = db.get(Facility, payload.hospital_id)
        if fac is None:
            raise HTTPException(status_code=404, detail="Hospital not found.")
        journey.hospital_id = fac.id
        if not payload.hospital_name:
            journey.hospital_name = fac.name
    if payload.hospital_name is not None:
        journey.hospital_name = payload.hospital_name.strip()
    if payload.doctor_name is not None:
        journey.doctor_name = payload.doctor_name.strip()
    if payload.care_plan_id is not None:
        plan = db.get(CarePlan, payload.care_plan_id)
        if plan is None or plan.user_id != user.id:
            raise HTTPException(status_code=404, detail="Care plan not found.")
        journey.care_plan_id = payload.care_plan_id
    if payload.description is not None:
        journey.description = payload.description.strip()
    if payload.start_date is not None:
        journey.start_date = payload.start_date
    if payload.expected_end_date is not None:
        journey.expected_end_date = payload.expected_end_date
    if payload.status is not None:
        journey.status = _validate_choice(payload.status, JOURNEY_STATUSES, "journey status")
    db.commit()
    db.refresh(journey)
    return _serialize_journey(journey, db, include_children=True)


@router.patch("/{journey_id}/status")
def update_journey_status(journey_id: int, payload: StatusPatch, db: Session = Depends(get_db), user: User = Depends(require_user)):
    journey = _get_journey(db, journey_id, user)
    journey.status = _validate_choice(payload.status, JOURNEY_STATUSES, "journey status")
    db.commit()
    db.refresh(journey)
    return _serialize_journey(journey, db, include_children=True)


@router.delete("/{journey_id}")
def delete_journey(journey_id: int, db: Session = Depends(get_db), user: User = Depends(require_user)):
    journey = _get_journey(db, journey_id, user)
    db.delete(journey)
    db.commit()
    return {"deleted": True}


# ---------------------------------------------------------------------------
# Milestones
# ---------------------------------------------------------------------------

@router.get("/{journey_id}/milestones")
def get_milestones(journey_id: int, db: Session = Depends(get_db), user: User = Depends(require_user)):
    journey = _get_journey(db, journey_id, user)
    rows = sorted(journey.milestones, key=lambda m: (m.scheduled_date or date.max, m.id))
    return {"milestones": [_serialize_milestone(m) for m in rows]}


@router.post("/{journey_id}/milestones", status_code=status.HTTP_201_CREATED)
def add_milestone(journey_id: int, payload: MilestoneIn, db: Session = Depends(get_db), user: User = Depends(require_user)):
    journey = _get_journey(db, journey_id, user)
    category = _validate_choice(payload.category, MILESTONE_CATEGORIES, "milestone category")
    status_val = _validate_choice(payload.status, MILESTONE_STATUSES, "milestone status")
    m = JourneyMilestone(
        journey_id=journey.id,
        title=payload.title.strip(),
        description=payload.description.strip(),
        category=category,
        scheduled_date=payload.scheduled_date,
        completed_at=datetime.now(timezone.utc).replace(tzinfo=None) if status_val == "completed" else None,
        status=status_val,
        notes=payload.notes.strip(),
    )
    db.add(m)
    db.commit()
    db.refresh(m)
    return _serialize_milestone(m)


@router.patch("/{journey_id}/milestones/{milestone_id}")
def update_milestone(journey_id: int, milestone_id: int, payload: MilestonePatch, db: Session = Depends(get_db), user: User = Depends(require_user)):
    _get_journey(db, journey_id, user)
    m = db.get(JourneyMilestone, milestone_id)
    if m is None or m.journey_id != journey_id:
        raise HTTPException(status_code=404, detail="Milestone not found.")
    if payload.title is not None:
        m.title = payload.title.strip()
    if payload.description is not None:
        m.description = payload.description.strip()
    if payload.category is not None:
        m.category = _validate_choice(payload.category, MILESTONE_CATEGORIES, "milestone category")
    if payload.scheduled_date is not None:
        m.scheduled_date = payload.scheduled_date
    if payload.notes is not None:
        m.notes = payload.notes.strip()
    if payload.status is not None:
        m.status = _validate_choice(payload.status, MILESTONE_STATUSES, "milestone status")
        m.completed_at = datetime.now(timezone.utc).replace(tzinfo=None) if m.status == "completed" else None
    db.commit()
    db.refresh(m)
    return _serialize_milestone(m)


@router.post("/{journey_id}/milestones/{milestone_id}/complete")
def complete_milestone(journey_id: int, milestone_id: int, db: Session = Depends(get_db), user: User = Depends(require_user)):
    _get_journey(db, journey_id, user)
    m = db.get(JourneyMilestone, milestone_id)
    if m is None or m.journey_id != journey_id:
        raise HTTPException(status_code=404, detail="Milestone not found.")
    m.status = "completed"
    m.completed_at = datetime.now(timezone.utc).replace(tzinfo=None)
    db.commit()
    db.refresh(m)
    return _serialize_milestone(m)


@router.delete("/{journey_id}/milestones/{milestone_id}")
def delete_milestone(journey_id: int, milestone_id: int, db: Session = Depends(get_db), user: User = Depends(require_user)):
    _get_journey(db, journey_id, user)
    m = db.get(JourneyMilestone, milestone_id)
    if m is None or m.journey_id != journey_id:
        raise HTTPException(status_code=404, detail="Milestone not found.")
    db.delete(m)
    db.commit()
    return {"deleted": True}


# ---------------------------------------------------------------------------
# Appointments
# ---------------------------------------------------------------------------

@router.get("/{journey_id}/appointments")
def get_appointments(journey_id: int, db: Session = Depends(get_db), user: User = Depends(require_user)):
    journey = _get_journey(db, journey_id, user)
    rows = sorted(journey.appointments, key=lambda a: (a.appointment_date, a.appointment_time, a.id))
    return {"appointments": [_serialize_appointment(a) for a in rows]}


@router.post("/{journey_id}/appointments", status_code=status.HTTP_201_CREATED)
def add_appointment(journey_id: int, payload: AppointmentIn, db: Session = Depends(get_db), user: User = Depends(require_user)):
    journey = _get_journey(db, journey_id, user)
    status_val = _validate_choice(payload.status, APPOINTMENT_STATUSES, "appointment status")
    a = JourneyAppointment(
        journey_id=journey.id,
        doctor_name=payload.doctor_name.strip(),
        hospital_name=payload.hospital_name.strip() or journey.hospital_name,
        appointment_date=payload.appointment_date,
        appointment_time=payload.appointment_time.strip(),
        appointment_type=payload.appointment_type.strip() or "consultation",
        notes=payload.notes.strip(),
        status=status_val,
    )
    db.add(a)
    db.commit()
    db.refresh(a)
    return _serialize_appointment(a)


@router.patch("/{journey_id}/appointments/{appointment_id}")
def update_appointment(journey_id: int, appointment_id: int, payload: AppointmentPatch, db: Session = Depends(get_db), user: User = Depends(require_user)):
    _get_journey(db, journey_id, user)
    a = db.get(JourneyAppointment, appointment_id)
    if a is None or a.journey_id != journey_id:
        raise HTTPException(status_code=404, detail="Appointment not found.")
    if payload.doctor_name is not None:
        a.doctor_name = payload.doctor_name.strip()
    if payload.hospital_name is not None:
        a.hospital_name = payload.hospital_name.strip()
    if payload.appointment_date is not None:
        a.appointment_date = payload.appointment_date
    if payload.appointment_time is not None:
        a.appointment_time = payload.appointment_time.strip()
    if payload.appointment_type is not None:
        a.appointment_type = payload.appointment_type.strip()
    if payload.notes is not None:
        a.notes = payload.notes.strip()
    if payload.status is not None:
        a.status = _validate_choice(payload.status, APPOINTMENT_STATUSES, "appointment status")
    db.commit()
    db.refresh(a)
    return _serialize_appointment(a)


@router.delete("/{journey_id}/appointments/{appointment_id}")
def cancel_or_delete_appointment(journey_id: int, appointment_id: int, db: Session = Depends(get_db), user: User = Depends(require_user)):
    _get_journey(db, journey_id, user)
    a = db.get(JourneyAppointment, appointment_id)
    if a is None or a.journey_id != journey_id:
        raise HTTPException(status_code=404, detail="Appointment not found.")
    a.status = "cancelled"
    db.commit()
    db.refresh(a)
    return _serialize_appointment(a)


# ---------------------------------------------------------------------------
# Expenses
# ---------------------------------------------------------------------------

@router.get("/{journey_id}/expenses")
def get_expenses(journey_id: int, db: Session = Depends(get_db), user: User = Depends(require_user)):
    journey = _get_journey(db, journey_id, user)
    rows = sorted(journey.expenses, key=lambda x: (x.expense_date, x.id), reverse=True)
    return {"expenses": [_serialize_expense(e) for e in rows]}


@router.get("/{journey_id}/expenses/summary")
def get_expenses_summary(journey_id: int, db: Session = Depends(get_db), user: User = Depends(require_user)):
    journey = _get_journey(db, journey_id, user)
    return _expense_summary(journey, db)


@router.post("/{journey_id}/expenses", status_code=status.HTTP_201_CREATED)
def add_expense(journey_id: int, payload: ExpenseIn, db: Session = Depends(get_db), user: User = Depends(require_user)):
    journey = _get_journey(db, journey_id, user)
    cat = _validate_choice(payload.category, EXPENSE_CATEGORIES, "expense category")
    if payload.milestone_id is not None:
        m = db.get(JourneyMilestone, payload.milestone_id)
        if m is None or m.journey_id != journey.id:
            raise HTTPException(status_code=404, detail="Milestone not found.")
    e = JourneyExpense(
        journey_id=journey.id,
        milestone_id=payload.milestone_id,
        title=payload.title.strip(),
        category=cat,
        amount=payload.amount,
        expense_date=payload.expense_date or date.today(),
        description=payload.description.strip(),
    )
    db.add(e)
    db.commit()
    db.refresh(e)
    return _serialize_expense(e)


@router.patch("/{journey_id}/expenses/{expense_id}")
def update_expense(journey_id: int, expense_id: int, payload: ExpensePatch, db: Session = Depends(get_db), user: User = Depends(require_user)):
    _get_journey(db, journey_id, user)
    e = db.get(JourneyExpense, expense_id)
    if e is None or e.journey_id != journey_id:
        raise HTTPException(status_code=404, detail="Expense not found.")
    if payload.milestone_id is not None:
        m = db.get(JourneyMilestone, payload.milestone_id)
        if m is None or m.journey_id != journey_id:
            raise HTTPException(status_code=404, detail="Milestone not found.")
        e.milestone_id = payload.milestone_id
    if payload.title is not None:
        e.title = payload.title.strip()
    if payload.category is not None:
        e.category = _validate_choice(payload.category, EXPENSE_CATEGORIES, "expense category")
    if payload.amount is not None:
        e.amount = payload.amount
    if payload.expense_date is not None:
        e.expense_date = payload.expense_date
    if payload.description is not None:
        e.description = payload.description.strip()
    db.commit()
    db.refresh(e)
    return _serialize_expense(e)


@router.delete("/{journey_id}/expenses/{expense_id}")
def delete_expense(journey_id: int, expense_id: int, db: Session = Depends(get_db), user: User = Depends(require_user)):
    _get_journey(db, journey_id, user)
    e = db.get(JourneyExpense, expense_id)
    if e is None or e.journey_id != journey_id:
        raise HTTPException(status_code=404, detail="Expense not found.")
    db.delete(e)
    db.commit()
    return {"deleted": True}


# ---------------------------------------------------------------------------
# Private Medical Documents
# ---------------------------------------------------------------------------

@router.get("/{journey_id}/documents")
def get_documents(journey_id: int, db: Session = Depends(get_db), user: User = Depends(require_user)):
    journey = _get_journey(db, journey_id, user)
    rows = sorted(journey.documents, key=lambda d: d.id, reverse=True)
    return {"documents": [_serialize_document(d) for d in rows]}


@router.post("/{journey_id}/documents", status_code=status.HTTP_201_CREATED)
def associate_document(journey_id: int, payload: DocumentLinkIn, db: Session = Depends(get_db), user: User = Depends(require_user)):
    journey = _get_journey(db, journey_id, user)
    doc_type = _validate_choice(payload.document_type, DOCUMENT_TYPES, "document type")
    if payload.milestone_id is not None:
        m = db.get(JourneyMilestone, payload.milestone_id)
        if m is None or m.journey_id != journey.id:
            raise HTTPException(status_code=404, detail="Milestone not found.")
    doc = JourneyDocument(
        journey_id=journey.id,
        milestone_id=payload.milestone_id,
        title=payload.title.strip(),
        document_type=doc_type,
        document_reference=payload.document_reference.strip(),
    )
    db.add(doc)
    db.commit()
    db.refresh(doc)
    return _serialize_document(doc)


@router.post("/{journey_id}/documents/upload", status_code=status.HTTP_201_CREATED)
def upload_document(journey_id: int, payload: DocumentUploadIn, db: Session = Depends(get_db), user: User = Depends(require_user)):
    journey = _get_journey(db, journey_id, user)
    doc_type = _validate_choice(payload.document_type, DOCUMENT_TYPES, "document type")
    if payload.milestone_id is not None:
        m = db.get(JourneyMilestone, payload.milestone_id)
        if m is None or m.journey_id != journey.id:
            raise HTTPException(status_code=404, detail="Milestone not found.")
    safe_name = Path(payload.file_name).name
    ext = Path(safe_name).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(status_code=422, detail="Unsupported file extension.")
    try:
        raw = base64.b64decode(payload.content_base64, validate=True)
    except Exception:
        raise HTTPException(status_code=422, detail="Invalid base64 file content.")
    if len(raw) == 0 or len(raw) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=422, detail="File size must be between 1 byte and 2 MB.")
    if ext == ".pdf" and not raw.lstrip().startswith(b"%PDF-"):
        raise HTTPException(status_code=422, detail="File signature does not match a valid PDF.")
    if ext in (".jpg", ".jpeg") and not raw.startswith(b"\xff\xd8\xff"):
        raise HTTPException(status_code=422, detail="File signature does not match a valid JPEG.")
    if ext == ".png" and not raw.startswith(b"\x89PNG\r\n\x1a\n"):
        raise HTTPException(status_code=422, detail="File signature does not match a valid PNG.")
    if any(sig in raw[:32768] for sig in (b"/JavaScript", b"<script", b"MZ\x90\x00")):
        raise HTTPException(status_code=422, detail="Unsafe active content rejected.")

    user_dir = (UPLOAD_ROOT / str(user.id)).resolve()
    user_dir.mkdir(parents=True, exist_ok=True)
    stored_key = f"{secrets.token_hex(12)}{ext}"
    target = (user_dir / stored_key).resolve()
    target.write_bytes(raw)

    doc = JourneyDocument(
        journey_id=journey.id,
        milestone_id=payload.milestone_id,
        title=payload.title.strip(),
        document_type=doc_type,
        document_reference=f"private:{user.id}/{stored_key}",
        file_name=safe_name,
        mime_type=payload.mime_type.strip() or "application/octet-stream",
        file_size=len(raw),
    )
    db.add(doc)
    db.commit()
    db.refresh(doc)
    return _serialize_document(doc)


@router.get("/{journey_id}/documents/{doc_id}/download")
def download_document(journey_id: int, doc_id: int, db: Session = Depends(get_db), user: User = Depends(require_user)):
    _get_journey(db, journey_id, user)
    doc = db.get(JourneyDocument, doc_id)
    if doc is None or doc.journey_id != journey_id:
        raise HTTPException(status_code=404, detail="Document not found.")
    if not doc.document_reference.startswith(f"private:{user.id}/"):
        raise HTTPException(status_code=404, detail="No uploaded file attached to this document.")
    rel = doc.document_reference.split("private:", 1)[1]
    file_path = (UPLOAD_ROOT / rel).resolve()
    try:
        file_path.relative_to(UPLOAD_ROOT.resolve())
    except ValueError:
        raise HTTPException(status_code=403, detail="Invalid document path.")
    if not file_path.is_file():
        raise HTTPException(status_code=404, detail="Document file missing.")
    return FileResponse(
        file_path,
        media_type=doc.mime_type or "application/octet-stream",
        filename=doc.file_name or file_path.name,
        headers={"Cache-Control": "private, no-store"},
    )


@router.delete("/{journey_id}/documents/{doc_id}")
def delete_document(journey_id: int, doc_id: int, db: Session = Depends(get_db), user: User = Depends(require_user)):
    _get_journey(db, journey_id, user)
    doc = db.get(JourneyDocument, doc_id)
    if doc is None or doc.journey_id != journey_id:
        raise HTTPException(status_code=404, detail="Document not found.")
    if doc.document_reference.startswith(f"private:{user.id}/"):
        rel = doc.document_reference.split("private:", 1)[1]
        file_path = (UPLOAD_ROOT / rel).resolve()
        if file_path.is_file():
            file_path.unlink(missing_ok=True)
    db.delete(doc)
    db.commit()
    return {"deleted": True}
