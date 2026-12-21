"""Controlled Tool Registry wrapping existing TRACE services."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any, Callable

from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

import ai

from ..models import (
    Appointment,
    AppointmentReminder,
    BloodBank,
    BloodDonorProfile,
    BloodRequest,
    CarePlan,
    Facility,
    FamilyMember,
    GovernmentScheme,
    JourneyAppointment,
    JourneyMilestone,
    MedicalDocument,
    MedicalHistoryEntry,
    PlanItem,
    ProviderEnquiry,
    TreatmentJourney,
    User,
)
from ..services.blood_intelligence import parse_blood_group, search_blood_banks_service
from ..services.document_intelligence import ask_document_question, compare_documents
from ..services.scheme_engine import evaluate_scheme


@dataclass
class ToolSpec:
    name: str
    description: str
    allowed_roles: set[str]
    mode: str  # read | write
    requires_approval: bool
    has_external_side_effects: bool
    schema: type[BaseModel]
    handler: Callable[[dict[str, Any], Session, User], dict[str, Any]]


class SearchHospitalsInput(BaseModel):
    city: str = Field(default="Indore", max_length=60)
    specialty: str | None = Field(default=None, max_length=60)
    limit: int = Field(default=3, ge=1, le=10)


class EstimateCostInput(BaseModel):
    treatment_id: str = Field(default="knee_replacement", max_length=80)
    city: str = Field(default="Indore", max_length=60)
    hospital_type: str = Field(default="private", max_length=20)
    room_class: str = Field(default="semi_private", max_length=20)


class SummarizeReportInput(BaseModel):
    text: str = Field(min_length=5, max_length=12000)


class BillCheckInput(BaseModel):
    treatment_id: str = Field(default="knee_replacement", max_length=80)
    city: str = Field(default="Indore", max_length=60)
    hospital_type: str = Field(default="private", max_length=20)
    quoted_total: float = Field(gt=0)


class EvaluateSchemesInput(BaseModel):
    state: str = Field(default="Madhya Pradesh", max_length=60)
    age: int | None = Field(default=None, ge=0, le=120)
    ration_card_category: str | None = Field(default=None, max_length=60)


class CreateCarePlanInput(BaseModel):
    title: str = Field(min_length=2, max_length=160)
    treatment_id: str = Field(default="knee_replacement", max_length=80)
    city: str = Field(default="Indore", max_length=60)
    patient_relation: str = Field(default="Self", max_length=40)


class CreateJourneyInput(BaseModel):
    title: str = Field(min_length=2, max_length=160)
    condition: str = Field(default="General care", max_length=120)
    treatment_slug: str = Field(default="", max_length=80)
    hospital_id: int | None = None
    doctor_name: str = Field(default="", max_length=120)
    include_initial_milestone: bool = True


class ListEnquiriesInput(BaseModel):
    status: str | None = Field(default=None, max_length=30)


class DraftEnquiryReplyInput(BaseModel):
    enquiry_id: int = Field(gt=0)
    draft_reply: str = Field(min_length=5, max_length=1500)


class QueryUserDocumentsInput(BaseModel):
    question: str = Field(min_length=2, max_length=600)
    category_hint: str | None = Field(default=None, max_length=60)
    compare_latest: bool = False


class TriageSymptomInput(BaseModel):
    query: str = Field(min_length=2, max_length=1200)
    lang: str = Field(default="en", max_length=5)


class CompareHospitalsInput(BaseModel):
    treatment_id: str = Field(default="knee_replacement", max_length=80)
    city: str = Field(default="Indore", max_length=60)
    room_class: str = Field(default="semi_private", max_length=20)
    limit: int = Field(default=3, ge=2, le=4)


def _run_search_hospitals(params: dict[str, Any], db: Session, user: User) -> dict[str, Any]:
    city_clean = "Bhopal" if params["city"].strip().lower() == "bhopal" else "Indore"
    rows = list(db.scalars(select(Facility).where(Facility.city == city_clean).order_by(Facility.name)))
    sp = (params.get("specialty") or "").strip().lower()
    if sp:
        rows = [f for f in rows if sp in (f.specialties or [])]
    rows = rows[: params["limit"]]
    return {
        "city": city_clean,
        "count": len(rows),
        "hospitals": [
            {
                "id": f.id,
                "name": f.name,
                "area": f.area,
                "city": f.city,
                "type": f.type,
                "price_band": f.price_band,
                "emergency": f.emergency,
                "doctors": (f.doctors or [])[:2],
            }
            for f in rows
        ],
    }


def _run_estimate_cost(params: dict[str, Any], db: Session, user: User) -> dict[str, Any]:
    res = ai.estimate_cost(params["treatment_id"], params["city"], params["hospital_type"], params["room_class"])
    return {
        "treatment_id": res["treatment_id"],
        "treatment_name": res["treatment_name"],
        "city": res["city"],
        "low": res["low"],
        "mid": res["mid"],
        "high": res["high"],
        "disclaimer": res["disclaimer"],
    }


def _run_summarize_report(params: dict[str, Any], db: Session, user: User) -> dict[str, Any]:
    res = ai.summarize_report(params["text"])
    return {
        "total_count": res["total_count"],
        "abnormal_count": res["abnormal_count"],
        "critical_count": res["critical_count"],
        "summary": res["summary"],
        "disclaimer": res["disclaimer"],
    }


def _run_bill_check(params: dict[str, Any], db: Session, user: User) -> dict[str, Any]:
    res = ai.bill_check(params["treatment_id"], params["city"], params["hospital_type"], params["quoted_total"])
    return {
        "verdict": res["verdict"],
        "quoted_total": res["quoted_total"],
        "benchmark_low": res["benchmark_low"],
        "benchmark_high": res["benchmark_high"],
        "potential_savings": res.get("potential_savings", 0),
        "summary": res["summary"],
    }


def _run_evaluate_schemes(params: dict[str, Any], db: Session, user: User) -> dict[str, Any]:
    schemes = list(db.scalars(select(GovernmentScheme).where(GovernmentScheme.is_active.is_(True))))
    results = [evaluate_scheme(s, params, official_verified=False) for s in schemes]
    return {
        "evaluated": len(results),
        "results": [
            {"slug": r["scheme_slug"], "name": r["scheme_name"], "status": r["status"], "explanation": r["explanation"]}
            for r in results
        ],
    }


def _run_create_care_plan(params: dict[str, Any], db: Session, user: User) -> dict[str, Any]:
    city_name = "Bhopal" if params["city"].strip().lower() == "bhopal" else "Indore"
    est = ai.estimate_cost(params["treatment_id"], city_name, "private", "semi_private")
    plan = CarePlan(
        user_id=user.id,
        title=params["title"].strip(),
        patient_relation=params["patient_relation"].strip() or "Self",
        treatment_slug=params["treatment_id"],
        city=city_name,
        target_date=date.today() + timedelta(days=14),
        budget=int(est["mid"]),
        notes="Created via TRACE AI Agent (with user approval).",
    )
    db.add(plan)
    db.flush()
    db.add(PlanItem(plan_id=plan.id, kind="consultation", title="Initial specialist consultation", planned_amount=int(est["items"][0]["mid"]) if est.get("items") else 500, due_date=date.today() + timedelta(days=2)))
    db.commit()
    db.refresh(plan)
    return {"care_plan_id": plan.id, "title": plan.title, "city": plan.city, "budget": plan.budget, "link": f"/plans/{plan.id}"}


def _run_create_journey(params: dict[str, Any], db: Session, user: User) -> dict[str, Any]:
    hosp_name = ""
    if params.get("hospital_id"):
        fac = db.get(Facility, params["hospital_id"])
        if fac:
            hosp_name = fac.name
    journey = TreatmentJourney(
        user_id=user.id,
        title=params["title"].strip(),
        condition=params["condition"].strip(),
        treatment_slug=params["treatment_slug"].strip(),
        hospital_id=params.get("hospital_id"),
        hospital_name=hosp_name,
        doctor_name=params["doctor_name"].strip(),
        start_date=date.today(),
        status="planned",
        description="Created via TRACE AI Agent (with user approval).",
    )
    db.add(journey)
    db.flush()
    if params.get("include_initial_milestone", True):
        db.add(
            JourneyMilestone(
                journey_id=journey.id,
                title="Initial consultation",
                category="initial_consultation",
                scheduled_date=date.today() + timedelta(days=2),
                status="upcoming",
            )
        )
        db.add(
            JourneyAppointment(
                journey_id=journey.id,
                doctor_name=params["doctor_name"].strip() or "Consulting Specialist",
                hospital_name=hosp_name,
                appointment_date=date.today() + timedelta(days=2),
                appointment_time="10:30 AM",
                appointment_type="Initial Consultation",
                status="scheduled",
            )
        )
    db.commit()
    db.refresh(journey)
    return {"journey_id": journey.id, "title": journey.title, "link": f"/journeys/{journey.id}"}


def _run_list_enquiries(params: dict[str, Any], db: Session, user: User) -> dict[str, Any]:
    if not user.organization_id:
        return {"enquiries": [], "count": 0, "note": "No provider organization assigned."}
    stmt = select(ProviderEnquiry).where(ProviderEnquiry.organization_id == user.organization_id).order_by(ProviderEnquiry.created_at.desc())
    if params.get("status"):
        stmt = stmt.where(ProviderEnquiry.status == params["status"].strip().lower())
    rows = list(db.scalars(stmt))
    return {
        "count": len(rows),
        "enquiries": [
            {"id": e.id, "patient_name": e.patient_name, "category": e.category, "summary": e.summary, "status": e.status}
            for e in rows
        ],
    }


def _run_draft_enquiry_reply(params: dict[str, Any], db: Session, user: User) -> dict[str, Any]:
    enq = db.get(ProviderEnquiry, params["enquiry_id"])
    if enq is None or enq.organization_id != user.organization_id:
        raise ValueError("Enquiry not found in your organization.")
    enq.draft_reply = params["draft_reply"].strip()
    enq.status = "drafted"
    db.commit()
    db.refresh(enq)
    return {"enquiry_id": enq.id, "status": enq.status, "draft_reply": enq.draft_reply}


def _run_query_user_documents(params: dict[str, Any], db: Session, user: User) -> dict[str, Any]:
    data = QueryUserDocumentsInput(**params)
    query = db.query(MedicalDocument).filter(MedicalDocument.user_id == user.id)
    if data.category_hint:
        query = query.filter(MedicalDocument.category == data.category_hint)
    docs = query.order_by(MedicalDocument.created_at.desc()).all()

    if not docs and data.category_hint:
        docs = db.query(MedicalDocument).filter(MedicalDocument.user_id == user.id).order_by(MedicalDocument.created_at.desc()).all()

    if not docs:
        return {
            "document_qa": True,
            "answer": "You don't have any uploaded documents in your Document Library yet. You can attach a PDF or image right here or upload one in Document Intelligence.",
            "citations": [],
            "documents_checked": 0,
        }

    if data.compare_latest and len(docs) >= 2:
        comp = compare_documents(docs[1], docs[0])
        return {
            "document_compare": True,
            "first_document": comp["first_document"],
            "second_document": comp["second_document"],
            "comparisons": comp["comparisons"],
            "summary": comp["summary"],
            "disclaimer": comp["disclaimer"],
        }

    q_lower = data.question.lower()
    target = docs[0]
    for d in docs:
        hay = f"{d.title} {d.category} {d.provider_name}".lower()
        if any(tok in hay for tok in ("discharge", "bill", "prescription", "lab", "blood", "mri", "insurance") if tok in q_lower):
            target = d
            break

    qa = ask_document_question(target, data.question)
    return {
        "document_qa": True,
        "document_id": target.id,
        "document_title": target.title,
        "answer": qa["answer"],
        "citations": qa["citations"],
        "disclaimer": qa["disclaimer"],
        "documents_checked": len(docs),
    }


def _run_triage_symptom(params: dict[str, Any], db: Session, user: User) -> dict[str, Any]:
    data = TriageSymptomInput(**params)
    res = ai.predict_specialty(data.query, lang=data.lang if data.lang in ("en", "hi") else "en")
    return {
        "triage": True,
        "emergency": bool(res.get("emergency")),
        "specialty": res.get("specialty") or "general_medicine",
        "specialty_label": res.get("specialty_label") or "General Medicine",
        "guidance": res.get("guidance") or "Guidance only — TRACE never provides a medical diagnosis. Please consult a qualified doctor.",
        "emergency_message": res.get("emergency_message"),
        "confidence": float(res.get("confidence") or 0.0),
    }


def _run_compare_hospitals(params: dict[str, Any], db: Session, user: User) -> dict[str, Any]:
    from ..routers.estimate import CompareIn, compare

    data = CompareHospitalsInput(**params)
    city_clean = "Bhopal" if data.city.strip().lower() == "bhopal" else "Indore"
    facs = list(db.scalars(select(Facility).where(Facility.city == city_clean).order_by(Facility.id.asc()).limit(data.limit)))
    if len(facs) < 2:
        return {"comparison": True, "city": city_clean, "rows": [], "summary": f"Not enough indexed hospitals in {city_clean} to compare."}
    payload = CompareIn(
        treatment_id=data.treatment_id,
        hospital_ids=[f.id for f in facs],
        city=city_clean.lower(),
        room_class=data.room_class,
        priority="best_match",
    )
    res = compare(payload, db)
    rows = res.get("rows") or res.get("items") or []
    return {
        "comparison": True,
        "city": city_clean,
        "treatment_name": res.get("treatment", {}).get("name") or res.get("treatment_name") or data.treatment_id.replace("_", " ").title(),
        "rows": [
            {
                "hospital_id": r.get("facility", {}).get("id") or r.get("hospital_id") or 0,
                "hospital_name": r.get("facility", {}).get("name") or r.get("hospital_name") or "Hospital",
                "price_band": r.get("facility", {}).get("price_band") or r.get("price_band") or "standard",
                "low": r.get("estimate", {}).get("low") or r.get("low") or 0,
                "mid": r.get("estimate", {}).get("mid") or r.get("mid") or 0,
                "high": r.get("estimate", {}).get("high") or r.get("high") or 0,
            }
            for r in rows
        ],
    }


class FamilyPhrInput(BaseModel):
    relation_hint: str = "self"


class RequestAppointmentInput(BaseModel):
    family_member_id: int | None = None
    hospital_id: int | None = None
    hospital_name: str = ""
    doctor_name: str = "Consulting Specialist"
    specialty: str = "general_medicine"
    preferred_date: str = ""
    preferred_time: str = "10:00"
    notes: str = ""


class RescheduleAppointmentInput(BaseModel):
    appointment_id: int
    preferred_date: str
    preferred_time: str = "10:00"


class CancelAppointmentInput(BaseModel):
    appointment_id: int


def _resolve_family_member(db: Session, user: User, relation_hint: str) -> FamilyMember | None:
    low = (relation_hint or "").lower()
    if not low or low == "self":
        return None
    members = db.scalars(select(FamilyMember).where(FamilyMember.user_id == user.id).order_by(FamilyMember.id.asc())).all()
    aliases = {
        "father": ("father", "papa", "dad"),
        "mother": ("mother", "mummy", "mom", "maa"),
        "spouse": ("spouse", "wife", "husband"),
        "child": ("child", "son", "daughter", "baby"),
    }
    for m in members:
        rel_low = (m.relation or "").lower()
        name_low = (m.full_name or "").lower()
        if rel_low in low or name_low in low:
            return m
        for key, words in aliases.items():
            if any(w in low for w in words) and (key in rel_low or any(w in rel_low for w in words)):
                return m
    return None


def _run_get_family_phr(params: dict[str, Any], db: Session, user: User) -> dict[str, Any]:
    data = FamilyPhrInput(**params)
    member = _resolve_family_member(db, user, data.relation_hint)
    if member is not None and not getattr(member, "consent_granted", True):
        return {
            "phr_summary": True,
            "blocked": True,
            "profile_name": member.full_name,
            "relation": member.relation,
            "message": f"Access to {member.full_name}'s health records is paused because consent was revoked.",
            "documents": [],
            "history": [],
            "appointments": [],
        }

    doc_stmt = select(MedicalDocument).where(MedicalDocument.user_id == user.id)
    hist_stmt = select(MedicalHistoryEntry).where(MedicalHistoryEntry.user_id == user.id)
    appt_stmt = select(Appointment).where(Appointment.user_id == user.id, Appointment.status != "cancelled")
    if member is not None:
        doc_stmt = doc_stmt.where(MedicalDocument.family_member_id == member.id)
        hist_stmt = hist_stmt.where(MedicalHistoryEntry.family_member_id == member.id)
        appt_stmt = appt_stmt.where(Appointment.family_member_id == member.id)
    elif (data.relation_hint or "").lower() == "self":
        doc_stmt = doc_stmt.where(MedicalDocument.family_member_id.is_(None))
        hist_stmt = hist_stmt.where(MedicalHistoryEntry.family_member_id.is_(None))

    docs = db.scalars(doc_stmt.order_by(MedicalDocument.created_at.desc()).limit(5)).all()
    hist = db.scalars(hist_stmt.order_by(MedicalHistoryEntry.created_at.desc()).limit(5)).all()
    appts = db.scalars(appt_stmt.order_by(Appointment.preferred_date.asc()).limit(5)).all()
    return {
        "phr_summary": True,
        "blocked": False,
        "family_member_id": member.id if member else None,
        "profile_name": member.full_name if member else user.name,
        "relation": member.relation if member else "Self",
        "documents": [{"id": d.id, "title": d.title, "category": d.category, "document_date": d.document_date} for d in docs],
        "history": [{"id": h.id, "entry_type": h.entry_type, "title": h.title, "source_type": h.source_type} for h in hist],
        "appointments": [{"id": a.id, "doctor_name": a.doctor_name, "hospital_name": a.hospital_name, "preferred_date": a.preferred_date, "status": a.status} for a in appts],
    }


def _run_request_appointment(params: dict[str, Any], db: Session, user: User) -> dict[str, Any]:
    data = RequestAppointmentInput(**params)
    pref_date = data.preferred_date or (date.today() + timedelta(days=2)).isoformat()
    hosp_name = data.hospital_name
    ext_contact = ""
    if data.hospital_id:
        fac = db.get(Facility, data.hospital_id)
        if fac:
            hosp_name = fac.name
            ext_contact = f"{fac.address}, {fac.area}, {fac.city}"
    appt = Appointment(
        user_id=user.id,
        family_member_id=data.family_member_id,
        hospital_id=data.hospital_id,
        hospital_name=hosp_name or "Selected Hospital",
        doctor_name=data.doctor_name,
        specialty=data.specialty,
        preferred_date=pref_date,
        preferred_time=data.preferred_time,
        appointment_type="in_person",
        status="requested",
        booking_mode="manual_request",
        preparation_questions=["What tests or reports should I bring?", "What are the expected consultation steps?"],
        notes=data.notes,
        external_contact=ext_contact,
    )
    db.add(appt)
    db.flush()
    db.add(
        AppointmentReminder(
            appointment_id=appt.id,
            user_id=user.id,
            remind_at=f"{pref_date} 08:00",
            channel="in_app",
            status="pending",
            message=f"Upcoming healthcare appointment on {pref_date} at {data.preferred_time}",
        )
    )
    db.commit()
    db.refresh(appt)
    return {
        "appointment_id": appt.id,
        "title": f"Appointment request at {appt.hospital_name} ({pref_date})",
        "status": appt.status,
        "link": "/appointments",
    }


def _run_reschedule_appointment(params: dict[str, Any], db: Session, user: User) -> dict[str, Any]:
    data = RescheduleAppointmentInput(**params)
    appt = db.get(Appointment, data.appointment_id)
    if appt is None or appt.user_id != user.id:
        raise ValueError("Appointment not found")
    appt.preferred_date = data.preferred_date
    appt.preferred_time = data.preferred_time
    appt.status = "rescheduled"
    db.commit()
    return {"appointment_id": appt.id, "title": f"Rescheduled appointment #{appt.id} to {data.preferred_date}", "link": "/appointments"}


def _run_cancel_appointment(params: dict[str, Any], db: Session, user: User) -> dict[str, Any]:
    data = CancelAppointmentInput(**params)
    appt = db.get(Appointment, data.appointment_id)
    if appt is None or appt.user_id != user.id:
        raise ValueError("Appointment not found")
    appt.status = "cancelled"
    db.commit()
    return {"appointment_id": appt.id, "title": f"Cancelled appointment #{appt.id}", "link": "/appointments"}


class SearchBloodBanksInput(BaseModel):
    city: str = "Indore"
    pin_code: str | None = None
    query: str | None = None
    blood_group: str | None = None
    component: str = "whole_blood"


class GetBloodRequestsInput(BaseModel):
    limit: int = 5


class CreateBloodRequestInput(BaseModel):
    blood_group: str = "O+"
    component: str = "whole_blood"
    city: str = "Indore"
    hospital_name: str = ""
    urgency: str = "urgent"
    notes: str = ""


def _run_search_blood_banks(params: dict[str, Any], db: Session, user: User) -> dict[str, Any]:
    data = SearchBloodBanksInput(**params)
    bg = parse_blood_group(data.blood_group) if data.blood_group else None
    res = search_blood_banks_service(
        db=db,
        city=data.city,
        pin_code=data.pin_code,
        query=data.query,
        blood_group=bg,
        component=data.component,
        limit=5,
    )
    donor_count = 0
    if bg:
        donor_count = (
            db.query(BloodDonorProfile)
            .filter(
                BloodDonorProfile.blood_group == bg,
                BloodDonorProfile.city == data.city,
                BloodDonorProfile.available == True,  # noqa: E712
                BloodDonorProfile.consent_granted == True,  # noqa: E712
                BloodDonorProfile.user_id != user.id,
            )
            .count()
        )
    return {
        "blood_banks_result": True,
        "city": data.city,
        "blood_group": bg,
        "component": data.component,
        "donor_count": donor_count,
        **res,
    }


def _run_get_blood_requests(params: dict[str, Any], db: Session, user: User) -> dict[str, Any]:
    data = GetBloodRequestsInput(**params)
    rows = (
        db.query(BloodRequest)
        .filter(BloodRequest.user_id == user.id)
        .order_by(BloodRequest.created_at.desc())
        .limit(data.limit)
        .all()
    )
    return {
        "blood_requests_result": True,
        "requests": [
            {
                "id": r.id,
                "blood_group": r.blood_group,
                "component": r.component,
                "city": r.city,
                "hospital_name": r.hospital_name,
                "status": r.status,
                "urgency": r.urgency,
            }
            for r in rows
        ],
    }


def _run_create_blood_request(params: dict[str, Any], db: Session, user: User) -> dict[str, Any]:
    data = CreateBloodRequestInput(**params)
    bg = parse_blood_group(data.blood_group) or data.blood_group.upper()
    banks = db.query(BloodBank).filter(BloodBank.city == data.city).limit(3).all()
    req = BloodRequest(
        user_id=user.id,
        blood_group=bg,
        component=data.component,
        city=data.city,
        hospital_name=data.hospital_name,
        urgency=data.urgency,
        notes=data.notes,
        status="submitted",
        contacted_banks=[{"id": b.id, "name": b.name, "phone": b.phone} for b in banks],
    )
    db.add(req)
    db.commit()
    db.refresh(req)
    return {
        "blood_request_id": req.id,
        "title": f"Blood request #{req.id} ({req.blood_group} {req.component} in {req.city})",
        "link": "/assistant",
    }


TOOL_REGISTRY: dict[str, ToolSpec] = {
    "search_hospitals": ToolSpec(
        name="search_hospitals",
        description="Search indexed hospitals by city and specialty",
        allowed_roles={"patient", "staff", "admin"},
        mode="read",
        requires_approval=False,
        has_external_side_effects=False,
        schema=SearchHospitalsInput,
        handler=_run_search_hospitals,
    ),
    "estimate_cost": ToolSpec(
        name="estimate_cost",
        description="Generate indicative treatment cost range",
        allowed_roles={"patient", "staff", "admin"},
        mode="read",
        requires_approval=False,
        has_external_side_effects=False,
        schema=EstimateCostInput,
        handler=_run_estimate_cost,
    ),
    "summarize_report": ToolSpec(
        name="summarize_report",
        description="Extract and explain lab report values",
        allowed_roles={"patient", "staff", "admin"},
        mode="read",
        requires_approval=False,
        has_external_side_effects=False,
        schema=SummarizeReportInput,
        handler=_run_summarize_report,
    ),
    "bill_check": ToolSpec(
        name="bill_check",
        description="Compare a hospital bill total against reference benchmarks",
        allowed_roles={"patient", "staff", "admin"},
        mode="read",
        requires_approval=False,
        has_external_side_effects=False,
        schema=BillCheckInput,
        handler=_run_bill_check,
    ),
    "evaluate_schemes": ToolSpec(
        name="evaluate_schemes",
        description="Run deterministic SchemeMatch eligibility check",
        allowed_roles={"patient", "admin"},
        mode="read",
        requires_approval=False,
        has_external_side_effects=False,
        schema=EvaluateSchemesInput,
        handler=_run_evaluate_schemes,
    ),
    "create_care_plan": ToolSpec(
        name="create_care_plan",
        description="Create a persistent Care Plan in the patient's account",
        allowed_roles={"patient", "admin"},
        mode="write",
        requires_approval=True,
        has_external_side_effects=False,
        schema=CreateCarePlanInput,
        handler=_run_create_care_plan,
    ),
    "create_treatment_journey": ToolSpec(
        name="create_treatment_journey",
        description="Create a Treatment Journey with initial consultation milestone & appointment",
        allowed_roles={"patient", "admin"},
        mode="write",
        requires_approval=True,
        has_external_side_effects=False,
        schema=CreateJourneyInput,
        handler=_run_create_journey,
    ),
    "list_provider_enquiries": ToolSpec(
        name="list_provider_enquiries",
        description="Retrieve pending patient enquiries for the provider's organization",
        allowed_roles={"staff", "admin"},
        mode="read",
        requires_approval=False,
        has_external_side_effects=False,
        schema=ListEnquiriesInput,
        handler=_run_list_enquiries,
    ),
    "draft_enquiry_reply": ToolSpec(
        name="draft_enquiry_reply",
        description="Save a prepared response draft for a provider enquiry",
        allowed_roles={"staff", "admin"},
        mode="write",
        requires_approval=True,
        has_external_side_effects=False,
        schema=DraftEnquiryReplyInput,
        handler=_run_draft_enquiry_reply,
    ),
    "query_user_documents": ToolSpec(
        name="query_user_documents",
        description="Search, explain, or compare authorized documents from the user's Document Library",
        allowed_roles={"patient", "admin"},
        mode="read",
        requires_approval=False,
        has_external_side_effects=False,
        schema=QueryUserDocumentsInput,
        handler=_run_query_user_documents,
    ),
    "triage_symptom": ToolSpec(
        name="triage_symptom",
        description="Screen symptoms for emergency red flags and suggest a relevant specialty without diagnosing",
        allowed_roles={"patient", "admin"},
        mode="read",
        requires_approval=False,
        has_external_side_effects=False,
        schema=TriageSymptomInput,
        handler=_run_triage_symptom,
    ),
    "compare_hospitals": ToolSpec(
        name="compare_hospitals",
        description="Compare indexed hospitals side by side for a treatment and city",
        allowed_roles={"patient", "admin"},
        mode="read",
        requires_approval=False,
        has_external_side_effects=False,
        schema=CompareHospitalsInput,
        handler=_run_compare_hospitals,
    ),
    "get_family_phr_summary": ToolSpec(
        name="get_family_phr_summary",
        description="Retrieve authorized Personal Health Records, medical history, and appointments for self or a consented family member",
        allowed_roles={"patient", "admin"},
        mode="read",
        requires_approval=False,
        has_external_side_effects=False,
        schema=FamilyPhrInput,
        handler=_run_get_family_phr,
    ),
    "request_appointment": ToolSpec(
        name="request_appointment",
        description="Create an appointment request with pre-visit checklist and reminder (requires user approval)",
        allowed_roles={"patient", "admin"},
        mode="write",
        requires_approval=True,
        has_external_side_effects=True,
        schema=RequestAppointmentInput,
        handler=_run_request_appointment,
    ),
    "reschedule_appointment": ToolSpec(
        name="reschedule_appointment",
        description="Reschedule an existing appointment (requires user approval)",
        allowed_roles={"patient", "admin"},
        mode="write",
        requires_approval=True,
        has_external_side_effects=False,
        schema=RescheduleAppointmentInput,
        handler=_run_reschedule_appointment,
    ),
    "cancel_appointment": ToolSpec(
        name="cancel_appointment",
        description="Cancel an existing appointment (requires user approval)",
        allowed_roles={"patient", "admin"},
        mode="write",
        requires_approval=True,
        has_external_side_effects=False,
        schema=CancelAppointmentInput,
        handler=_run_cancel_appointment,
    ),
    "search_blood_banks": ToolSpec(
        name="search_blood_banks",
        description="Search licensed blood banks, verification status, contact details, and anonymized consented donor counts",
        allowed_roles={"patient", "staff", "admin"},
        mode="read",
        requires_approval=False,
        has_external_side_effects=False,
        schema=SearchBloodBanksInput,
        handler=_run_search_blood_banks,
    ),
    "get_blood_requests": ToolSpec(
        name="get_blood_requests",
        description="Retrieve the authenticated user's blood assistance requests and statuses",
        allowed_roles={"patient", "admin"},
        mode="read",
        requires_approval=False,
        has_external_side_effects=False,
        schema=GetBloodRequestsInput,
        handler=_run_get_blood_requests,
    ),
    "create_blood_request": ToolSpec(
        name="create_blood_request",
        description="Prepare and submit a blood assistance request (requires explicit user approval before sharing details)",
        allowed_roles={"patient", "admin"},
        mode="write",
        requires_approval=True,
        has_external_side_effects=True,
        schema=CreateBloodRequestInput,
        handler=_run_create_blood_request,
    ),
}
