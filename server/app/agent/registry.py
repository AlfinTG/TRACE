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
    CarePlan,
    Facility,
    GovernmentScheme,
    JourneyAppointment,
    JourneyMilestone,
    MedicalDocument,
    PlanItem,
    ProviderEnquiry,
    TreatmentJourney,
    User,
)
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
            {"id": f.id, "name": f.name, "area": f.area, "city": f.city, "type": f.type, "price_band": f.price_band, "emergency": f.emergency}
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
}
