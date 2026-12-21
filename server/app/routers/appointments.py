"""Standalone Appointment Management & Reminder router."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Appointment, AppointmentReminder, Facility, FamilyMember, User
from ..security import require_user

router = APIRouter(prefix="/api/appointments", tags=["appointments"])

VALID_STATUSES = {"requested", "pending_confirmation", "confirmed", "rescheduled", "cancelled", "completed"}


class AppointmentIn(BaseModel):
    family_member_id: int | None = None
    hospital_id: int | None = None
    hospital_name: str = Field(default="", max_length=160)
    doctor_name: str = Field(default="Consulting Specialist", max_length=120)
    specialty: str = Field(default="general_medicine", max_length=80)
    preferred_date: str = Field(min_length=4, max_length=20)
    preferred_time: str = Field(default="10:00", max_length=20)
    appointment_type: str = Field(default="in_person", max_length=30)
    idempotency_key: str | None = Field(default=None, max_length=80)
    preparation_questions: list[str] = Field(default_factory=list)
    notes: str = Field(default="", max_length=1000)


class AppointmentPatch(BaseModel):
    preferred_date: str | None = Field(default=None, max_length=20)
    preferred_time: str | None = Field(default=None, max_length=20)
    status: str | None = None
    preparation_questions: list[str] | None = None
    notes: str | None = Field(default=None, max_length=1000)


class ReminderIn(BaseModel):
    remind_at: str = Field(min_length=4, max_length=40)
    message: str = Field(default="Upcoming healthcare appointment reminder", max_length=240)


def _serialize_appointment(a: Appointment, member_name: str | None = None) -> dict:
    return {
        "id": a.id,
        "family_member_id": a.family_member_id,
        "family_member_name": member_name or "Self",
        "hospital_id": a.hospital_id,
        "hospital_name": a.hospital_name,
        "doctor_name": a.doctor_name,
        "specialty": a.specialty,
        "preferred_date": a.preferred_date,
        "preferred_time": a.preferred_time,
        "appointment_type": a.appointment_type,
        "status": a.status,
        "booking_mode": a.booking_mode,
        "preparation_questions": a.preparation_questions or [],
        "notes": a.notes,
        "external_contact": a.external_contact,
        "reminders": [
            {"id": r.id, "remind_at": r.remind_at, "channel": r.channel, "status": r.status, "message": r.message}
            for r in (a.reminders or [])
        ],
        "created_at": a.created_at.isoformat() if a.created_at else None,
    }


@router.get("")
def list_appointments(
    family_member_id: int | None = Query(default=None),
    status: str = Query(default=""),
    db: Session = Depends(get_db),
    user: User = Depends(require_user),
):
    stmt = select(Appointment).where(Appointment.user_id == user.id)
    if family_member_id is not None:
        stmt = stmt.where(Appointment.family_member_id == family_member_id)
    if status:
        stmt = stmt.where(Appointment.status == status)
    rows = db.scalars(stmt.order_by(Appointment.preferred_date.asc(), Appointment.id.desc())).all()
    members = {m.id: m.full_name for m in db.scalars(select(FamilyMember).where(FamilyMember.user_id == user.id)).all()}
    return {
        "appointments": [_serialize_appointment(a, members.get(a.family_member_id) if a.family_member_id else "Self") for a in rows],
        "integration_note": "TRACE records appointment requests and preparation checklists locally. Live hospital OPD slot confirmation requires calling or booking directly with the facility.",
    }


@router.post("", status_code=201)
def create_appointment(payload: AppointmentIn, db: Session = Depends(get_db), user: User = Depends(require_user)):
    # Idempotency check to prevent duplicate booking requests
    if payload.idempotency_key:
        existing = db.scalar(
            select(Appointment).where(
                Appointment.user_id == user.id,
                Appointment.idempotency_key == payload.idempotency_key,
            )
        )
        if existing:
            return {"appointment": _serialize_appointment(existing), "duplicate_prevented": True}

    member_name = "Self"
    if payload.family_member_id is not None:
        member = db.get(FamilyMember, payload.family_member_id)
        if member is None or member.user_id != user.id:
            raise HTTPException(status_code=404, detail="Family member not found")
        if not getattr(member, "consent_granted", True):
            raise HTTPException(status_code=403, detail="Consent for this family member is currently revoked")
        member_name = member.full_name

    hospital_name = payload.hospital_name.strip()
    external_contact = ""
    if payload.hospital_id is not None:
        fac = db.get(Facility, payload.hospital_id)
        if fac is None:
            raise HTTPException(status_code=404, detail="Hospital not found")
        hospital_name = fac.name
        external_contact = f"{fac.address}, {fac.area}, {fac.city}"

    appt = Appointment(
        user_id=user.id,
        family_member_id=payload.family_member_id,
        hospital_id=payload.hospital_id,
        hospital_name=hospital_name or "Selected Hospital",
        doctor_name=payload.doctor_name.strip() or "Consulting Specialist",
        specialty=payload.specialty.strip() or "general_medicine",
        preferred_date=payload.preferred_date.strip(),
        preferred_time=payload.preferred_time.strip() or "10:00",
        appointment_type=payload.appointment_type.strip() or "in_person",
        status="requested",
        booking_mode="manual_request",
        idempotency_key=payload.idempotency_key,
        preparation_questions=payload.preparation_questions or [
            "What tests or reports should I bring?",
            "What are the expected consultation and follow-up steps?",
        ],
        notes=payload.notes.strip(),
        external_contact=external_contact,
    )
    db.add(appt)
    db.flush()

    # Non-PII reminder (never expose diagnosis/conditions in reminder text)
    db.add(
        AppointmentReminder(
            appointment_id=appt.id,
            user_id=user.id,
            remind_at=f"{appt.preferred_date} 08:00",
            channel="in_app",
            status="pending",
            message=f"Upcoming healthcare appointment on {appt.preferred_date} at {appt.preferred_time}",
        )
    )
    db.commit()
    db.refresh(appt)
    return {"appointment": _serialize_appointment(appt, member_name), "duplicate_prevented": False}


@router.patch("/{appt_id}")
def update_appointment(appt_id: int, payload: AppointmentPatch, db: Session = Depends(get_db), user: User = Depends(require_user)):
    appt = db.get(Appointment, appt_id)
    if appt is None or appt.user_id != user.id:
        raise HTTPException(status_code=404, detail="Appointment not found")
    data = payload.model_dump(exclude_none=True)
    if "status" in data and data["status"] not in VALID_STATUSES:
        raise HTTPException(status_code=400, detail="Invalid appointment status")
    if ("preferred_date" in data or "preferred_time" in data) and "status" not in data:
        appt.status = "rescheduled"
    for k, v in data.items():
        setattr(appt, k, v.strip() if isinstance(v, str) else v)
    db.commit()
    db.refresh(appt)
    return {"appointment": _serialize_appointment(appt)}


@router.post("/{appt_id}/cancel")
def cancel_appointment(appt_id: int, db: Session = Depends(get_db), user: User = Depends(require_user)):
    appt = db.get(Appointment, appt_id)
    if appt is None or appt.user_id != user.id:
        raise HTTPException(status_code=404, detail="Appointment not found")
    appt.status = "cancelled"
    for r in appt.reminders:
        if r.status == "pending":
            r.status = "dismissed"
    db.commit()
    db.refresh(appt)
    return {"appointment": _serialize_appointment(appt)}


@router.post("/{appt_id}/reminders", status_code=201)
def add_reminder(appt_id: int, payload: ReminderIn, db: Session = Depends(get_db), user: User = Depends(require_user)):
    appt = db.get(Appointment, appt_id)
    if appt is None or appt.user_id != user.id:
        raise HTTPException(status_code=404, detail="Appointment not found")
    rem = AppointmentReminder(
        appointment_id=appt.id,
        user_id=user.id,
        remind_at=payload.remind_at.strip(),
        channel="in_app",
        status="pending",
        message=payload.message.strip(),
    )
    db.add(rem)
    db.commit()
    db.refresh(rem)
    return {"reminder": {"id": rem.id, "remind_at": rem.remind_at, "status": rem.status, "message": rem.message}}


@router.get("/reminders")
def list_reminders(db: Session = Depends(get_db), user: User = Depends(require_user)):
    rows = db.scalars(
        select(AppointmentReminder)
        .where(AppointmentReminder.user_id == user.id, AppointmentReminder.status == "pending")
        .order_by(AppointmentReminder.remind_at.asc())
    ).all()
    return {
        "reminders": [
            {"id": r.id, "appointment_id": r.appointment_id, "remind_at": r.remind_at, "status": r.status, "message": r.message}
            for r in rows
        ]
    }
