"""Shared HealthcareContext API for continuous cross-module workflow persistence."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import FamilyMember, HealthcareContext, User
from ..security import require_user

router = APIRouter(prefix="/api/context", tags=["context"])


class ContextPatch(BaseModel):
    conversation_id: int | None = None
    task_id: int | None = None
    user_objective: str | None = Field(default=None, max_length=400)
    intent: str | None = Field(default=None, max_length=60)
    sub_intent: str | None = Field(default=None, max_length=80)
    city: str | None = Field(default=None, max_length=60)
    locality: str | None = Field(default=None, max_length=120)
    specialty: str | None = Field(default=None, max_length=80)
    condition: str | None = Field(default=None, max_length=160)
    treatment: str | None = Field(default=None, max_length=80)
    procedure: str | None = Field(default=None, max_length=120)
    selected_hospital_id: int | None = None
    selected_hospital_name: str | None = Field(default=None, max_length=180)
    selected_doctor: str | None = Field(default=None, max_length=120)
    selected_diagnostic_centre: str | None = Field(default=None, max_length=160)
    selected_family_member_id: int | None = None
    budget: int | None = None
    insurance_information: str | None = Field(default=None, max_length=200)
    previously_provided_answers: dict[str, Any] | None = None
    pending_information: list[str] | None = None
    workflow_stage: str | None = Field(default=None, max_length=60)
    provenance: dict[str, str] | None = None
    switch_task: bool = False


def serialize_context(ctx: HealthcareContext | None) -> dict[str, Any]:
    if ctx is None:
        return {
            "conversation_id": None,
            "task_id": None,
            "user_objective": "",
            "intent": "",
            "sub_intent": "",
            "city": "",
            "locality": "",
            "specialty": "",
            "condition": "",
            "treatment": "",
            "procedure": "",
            "selected_hospital_id": None,
            "selected_hospital_name": "",
            "selected_doctor": "",
            "selected_diagnostic_centre": "",
            "selected_family_member_id": None,
            "budget": None,
            "insurance_information": "",
            "previously_provided_answers": {},
            "pending_information": [],
            "workflow_stage": "idle",
            "provenance": {},
            "task_history": [],
        }
    return {
        "conversation_id": ctx.conversation_id,
        "task_id": ctx.task_id,
        "user_objective": ctx.user_objective,
        "intent": ctx.intent,
        "sub_intent": ctx.sub_intent,
        "city": ctx.city,
        "locality": ctx.locality,
        "specialty": ctx.specialty,
        "condition": ctx.condition,
        "treatment": ctx.treatment,
        "procedure": ctx.procedure,
        "selected_hospital_id": ctx.selected_hospital_id,
        "selected_hospital_name": ctx.selected_hospital_name,
        "selected_doctor": ctx.selected_doctor,
        "selected_diagnostic_centre": ctx.selected_diagnostic_centre,
        "selected_family_member_id": ctx.selected_family_member_id,
        "budget": ctx.budget,
        "insurance_information": ctx.insurance_information,
        "previously_provided_answers": ctx.previously_provided_answers or {},
        "pending_information": ctx.pending_information or [],
        "workflow_stage": ctx.workflow_stage,
        "provenance": ctx.provenance or {},
        "task_history": ctx.task_history or [],
        "updated_at": ctx.updated_at.isoformat() if ctx.updated_at else None,
    }


def upsert_healthcare_context(db: Session, user_id: int, updates: dict[str, Any], switch_task: bool = False) -> HealthcareContext:
    ctx = db.scalar(select(HealthcareContext).where(HealthcareContext.user_id == user_id))
    if ctx is None:
        ctx = HealthcareContext(user_id=user_id)
        db.add(ctx)
        db.flush()

    if switch_task and (ctx.intent or ctx.specialty or ctx.treatment or ctx.user_objective):
        archived = list(ctx.task_history or [])
        archived.append({
            "user_objective": ctx.user_objective,
            "intent": ctx.intent,
            "city": ctx.city,
            "specialty": ctx.specialty,
            "treatment": ctx.treatment,
            "selected_hospital_id": ctx.selected_hospital_id,
            "selected_hospital_name": ctx.selected_hospital_name,
        })
        ctx.task_history = archived[-10:]
        # Clear task-specific medical fields so previous specialty/procedure never contaminates the new task
        for clear_field in ("intent", "sub_intent", "specialty", "condition", "treatment", "procedure", "selected_hospital_id", "selected_hospital_name", "selected_doctor", "pending_information"):
            if clear_field not in updates:
                setattr(ctx, clear_field, [] if clear_field == "pending_information" else (None if clear_field == "selected_hospital_id" else ""))

    if "selected_family_member_id" in updates and updates["selected_family_member_id"] is not None:
        fam = db.get(FamilyMember, updates["selected_family_member_id"])
        if fam is None or fam.user_id != user_id:
            raise HTTPException(status_code=404, detail="Family member not found")

    if "provenance" in updates and isinstance(updates["provenance"], dict):
        merged_prov = dict(ctx.provenance or {})
        merged_prov.update(updates.pop("provenance"))
        ctx.provenance = merged_prov

    if "previously_provided_answers" in updates and isinstance(updates["previously_provided_answers"], dict):
        merged_ans = dict(ctx.previously_provided_answers or {})
        merged_ans.update(updates.pop("previously_provided_answers"))
        ctx.previously_provided_answers = merged_ans

    for k, v in updates.items():
        if v is not None and hasattr(ctx, k):
            setattr(ctx, k, v.strip() if isinstance(v, str) else v)

    db.commit()
    db.refresh(ctx)
    return ctx


@router.get("")
def get_my_context(db: Session = Depends(get_db), user: User = Depends(require_user)):
    ctx = db.scalar(select(HealthcareContext).where(HealthcareContext.user_id == user.id))
    return {"context": serialize_context(ctx)}


@router.put("")
def update_my_context(payload: ContextPatch, db: Session = Depends(get_db), user: User = Depends(require_user)):
    data = payload.model_dump(exclude_none=True)
    switch_task = bool(data.pop("switch_task", False))
    ctx = upsert_healthcare_context(db, user.id, data, switch_task=switch_task)
    return {"context": serialize_context(ctx)}


@router.post("/reset")
def reset_my_context(db: Session = Depends(get_db), user: User = Depends(require_user)):
    ctx = upsert_healthcare_context(db, user.id, {"user_objective": "", "workflow_stage": "idle"}, switch_task=True)
    return {"context": serialize_context(ctx)}
