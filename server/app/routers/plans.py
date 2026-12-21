"""Care plans: budgets, planned items, expenses and calendar download."""
from __future__ import annotations

from datetime import date, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

import ai

from ..database import get_db
from ..models import CarePlan, Expense, Facility, PlanItem, User
from ..security import require_user
from ..services.ics import build_plan_ics

router = APIRouter(prefix="/api/plans", tags=["plans"])

ITEM_KINDS = ["consultation", "test", "procedure", "follow_up", "other"]
EXPENSE_CATEGORIES = ["consultation", "test", "procedure", "room", "medicines", "follow_up", "other"]
AUTO_SCHEDULE = {
    "consultation": ("consultation", "First consultation", "पहला परामर्श", 2),
    "diagnostics": ("test", "Tests and diagnostics", "जांच और परीक्षण", 4),
    "procedure": ("procedure", "Procedure or surgery", "प्रक्रिया या ऑपरेशन", 7),
    "room": ("other", "Room stay", "कमरे में रहना", 7),
    "medicines": ("other", "Medicines", "दवाइयाँ", 10),
    "follow_up": ("follow_up", "Follow-up visit", "फॉलो-अप मुलाकात", 14),
}


class PlanItemIn(BaseModel):
    kind: str = "other"
    title: str = Field(min_length=1, max_length=200)
    planned_amount: int = Field(default=0, ge=0)
    due_date: date | None = None


class PlanIn(BaseModel):
    title: str = Field(min_length=2, max_length=160)
    patient_relation: str = Field(default="Self", max_length=60)
    treatment_id: str
    city: str = "indore"
    facility_id: int | None = None
    facility_name: str | None = None
    target_date: date | None = None
    budget: int | None = Field(default=None, ge=0)
    notes: str = Field(default="", max_length=1000)
    items: list[PlanItemIn] | None = None


class PlanPatch(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=160)
    patient_relation: str | None = Field(default=None, max_length=60)
    treatment_id: str | None = None
    city: str | None = None
    facility_id: int | None = None
    facility_name: str | None = None
    target_date: date | None = None
    budget: int | None = Field(default=None, ge=0)
    notes: str | None = Field(default=None, max_length=1000)


class ItemPatch(BaseModel):
    kind: str | None = None
    title: str | None = Field(default=None, min_length=1, max_length=200)
    planned_amount: int | None = Field(default=None, ge=0)
    due_date: date | None = None
    done: bool | None = None


class ExpenseIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    category: str = "other"
    amount: int = Field(gt=0)
    spent_on: date | None = None
    note: str = Field(default="", max_length=300)


def _get_plan(db: Session, plan_id: int, user: User) -> CarePlan:
    plan = db.get(CarePlan, plan_id)
    if plan is None or plan.user_id != user.id:
        raise HTTPException(status_code=404, detail="Care plan not found.")
    return plan


def _serialize(plan: CarePlan) -> dict:
    today = date.today()
    treatment = next((t for t in ai.cost_model.load_treatments() if t["slug"] == plan.treatment_slug), None)
    items = [
        {
            "id": item.id,
            "kind": item.kind,
            "title": item.title,
            "planned_amount": item.planned_amount,
            "due_date": item.due_date.isoformat() if item.due_date else None,
            "done": item.done,
        }
        for item in plan.items
    ]
    expenses = [
        {
            "id": exp.id,
            "title": exp.title,
            "category": exp.category,
            "amount": exp.amount,
            "spent_on": exp.spent_on.isoformat() if exp.spent_on else None,
            "note": exp.note,
        }
        for exp in plan.expenses
    ]
    planned_total = sum(item.planned_amount for item in plan.items)
    spent = sum(exp.amount for exp in plan.expenses)
    budget = plan.budget or 0
    expected_nights = int(treatment.get("nights", 0)) if treatment else 0
    estimated_range = None
    if treatment:
        try:
            est = ai.estimate_cost(plan.treatment_slug, plan.city.lower(), "private", "semi_private")
            estimated_range = {"low": est["low"], "mid": est["mid"], "high": est["high"]}
        except Exception:
            estimated_range = None
    reminders = [
        {
            "item_id": item.id,
            "title": item.title,
            "kind": item.kind,
            "due_date": item.due_date.isoformat(),
            "days_away": (item.due_date - today).days,
            "overdue": item.due_date < today,
            "planned_amount": item.planned_amount,
        }
        for item in sorted(plan.items, key=lambda i: (i.due_date is None, i.due_date or date.max))
        if item.due_date and not item.done
    ]
    return {
        "id": plan.id,
        "title": plan.title,
        "patient_relation": plan.patient_relation,
        "treatment_id": plan.treatment_slug,
        "treatment_name": treatment["name"] if treatment else plan.treatment_slug,
        "treatment_name_hi": treatment["name_hi"] if treatment else plan.treatment_slug,
        "city": plan.city,
        "facility_id": plan.facility_id,
        "facility_name": plan.facility_name,
        "target_date": plan.target_date.isoformat() if plan.target_date else None,
        "budget": budget,
        "notes": plan.notes,
        "expected_nights": expected_nights,
        "estimated_range": estimated_range,
        "created_at": plan.created_at.isoformat() if plan.created_at else None,
        "updated_at": plan.updated_at.isoformat() if plan.updated_at else None,
        "items": items,
        "expenses": expenses,
        "reminders": reminders,
        "totals": {
            "budget": budget,
            "planned": planned_total,
            "spent": spent,
            "remaining": budget - spent,
            "planned_remaining": budget - planned_total,
            "spent_percent": round(spent / budget * 100, 1) if budget else 0.0,
            "planned_percent": round(planned_total / budget * 100, 1) if budget else 0.0,
            "items_done": sum(1 for i in plan.items if i.done),
            "items_total": len(plan.items),
        },
        "disclaimer": "Care plans are personal notes on synthetic sample estimates. They are not medical advice or a hospital bill.",
    }


@router.get("")
def list_plans(db: Session = Depends(get_db), user: User = Depends(require_user)):
    plans = list(db.scalars(select(CarePlan).where(CarePlan.user_id == user.id).order_by(CarePlan.created_at.desc())))
    return {"plans": [_serialize(p) for p in plans], "count": len(plans)}


@router.post("", status_code=201)
def create_plan(payload: PlanIn, db: Session = Depends(get_db), user: User = Depends(require_user)):
    try:
        ai.cost_model.get_treatment(payload.treatment_id)
        city = ai.cost_model.normalize_city(payload.city)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    facility = None
    facility_name = (payload.facility_name or "").strip()
    if payload.facility_id is not None:
        facility = db.get(Facility, payload.facility_id)
        if facility is None:
            raise HTTPException(status_code=404, detail="Hospital not found.")
        facility_name = facility.name
        city = facility.city
    fac_type = facility.type if facility else "private"
    index = float(facility.price_index) if facility else 1.0
    try:
        est = ai.estimate_cost(payload.treatment_id, city, fac_type, "semi_private")
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))

    target_date = payload.target_date or (date.today() + timedelta(days=14))
    budget = payload.budget if payload.budget is not None else int(round(est["mid"] * index / 10) * 10)
    plan = CarePlan(
        user_id=user.id,
        title=payload.title.strip(),
        patient_relation=payload.patient_relation.strip() or "Self",
        treatment_slug=payload.treatment_id,
        city=city,
        facility_id=facility.id if facility else None,
        facility_name=facility_name,
        target_date=target_date,
        budget=budget,
        notes=payload.notes,
    )
    db.add(plan)
    db.flush()

    if payload.items:
        for item in payload.items:
            if item.kind not in ITEM_KINDS:
                raise HTTPException(status_code=422, detail=f"Item kind must be one of {', '.join(ITEM_KINDS)}.")
            db.add(
                PlanItem(
                    plan_id=plan.id,
                    kind=item.kind,
                    title=item.title.strip(),
                    planned_amount=item.planned_amount,
                    due_date=item.due_date,
                )
            )
    else:
        start = date.today()
        for est_item in est["items"]:
            kind, title_en, title_hi, offset = AUTO_SCHEDULE.get(est_item["key"], ("other", est_item["label"], est_item["label_hi"], 7))
            amount = int(round(est_item["mid"] * index / 10) * 10)
            db.add(
                PlanItem(
                    plan_id=plan.id,
                    kind=kind,
                    title=est_item["label"],
                    planned_amount=amount,
                    due_date=start + timedelta(days=offset),
                )
            )
    db.commit()
    db.refresh(plan)
    return _serialize(plan)


@router.get("/{plan_id}")
def get_plan(plan_id: int, db: Session = Depends(get_db), user: User = Depends(require_user)):
    return _serialize(_get_plan(db, plan_id, user))


@router.patch("/{plan_id}")
def patch_plan(plan_id: int, payload: PlanPatch, db: Session = Depends(get_db), user: User = Depends(require_user)):
    plan = _get_plan(db, plan_id, user)
    data = payload.model_dump(exclude_unset=True)
    if "treatment_id" in data and data["treatment_id"]:
        try:
            ai.cost_model.get_treatment(data["treatment_id"])
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc))
        plan.treatment_slug = data.pop("treatment_id")
    else:
        data.pop("treatment_id", None)
    if "city" in data and data["city"]:
        try:
            plan.city = ai.cost_model.normalize_city(data.pop("city"))
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc))
    else:
        data.pop("city", None)
    if "facility_id" in data:
        fid = data.pop("facility_id")
        if fid is None:
            plan.facility_id = None
            if "facility_name" not in data:
                plan.facility_name = ""
        else:
            fac = db.get(Facility, fid)
            if fac is None:
                raise HTTPException(status_code=404, detail="Hospital not found.")
            plan.facility_id = fac.id
            plan.facility_name = fac.name
            plan.city = fac.city
    for key, value in data.items():
        if value is not None:
            setattr(plan, key, value.strip() if isinstance(value, str) else value)
    db.commit()
    db.refresh(plan)
    return _serialize(plan)


@router.delete("/{plan_id}")
def delete_plan(plan_id: int, db: Session = Depends(get_db), user: User = Depends(require_user)):
    plan = _get_plan(db, plan_id, user)
    db.delete(plan)
    db.commit()
    return {"deleted": True, "id": plan_id}


@router.post("/{plan_id}/items", status_code=201)
def add_item(plan_id: int, payload: PlanItemIn, db: Session = Depends(get_db), user: User = Depends(require_user)):
    plan = _get_plan(db, plan_id, user)
    if payload.kind not in ITEM_KINDS:
        raise HTTPException(status_code=422, detail=f"Item kind must be one of {', '.join(ITEM_KINDS)}.")
    db.add(PlanItem(plan_id=plan.id, kind=payload.kind, title=payload.title.strip(), planned_amount=payload.planned_amount, due_date=payload.due_date))
    db.commit()
    db.refresh(plan)
    return _serialize(plan)


@router.patch("/{plan_id}/items/{item_id}")
def patch_item(plan_id: int, item_id: int, payload: ItemPatch, db: Session = Depends(get_db), user: User = Depends(require_user)):
    plan = _get_plan(db, plan_id, user)
    item = db.get(PlanItem, item_id)
    if item is None or item.plan_id != plan.id:
        raise HTTPException(status_code=404, detail="Plan item not found.")
    data = payload.model_dump(exclude_unset=True)
    if "kind" in data and data["kind"] not in ITEM_KINDS:
        raise HTTPException(status_code=422, detail=f"Item kind must be one of {', '.join(ITEM_KINDS)}.")
    for key, value in data.items():
        if key == "due_date":
            item.due_date = value
        elif value is not None:
            setattr(item, key, value.strip() if isinstance(value, str) else value)
    db.commit()
    db.refresh(plan)
    return _serialize(plan)


@router.delete("/{plan_id}/items/{item_id}")
def delete_item(plan_id: int, item_id: int, db: Session = Depends(get_db), user: User = Depends(require_user)):
    plan = _get_plan(db, plan_id, user)
    item = db.get(PlanItem, item_id)
    if item is None or item.plan_id != plan.id:
        raise HTTPException(status_code=404, detail="Plan item not found.")
    db.delete(item)
    db.commit()
    db.refresh(plan)
    return _serialize(plan)


@router.post("/{plan_id}/expenses", status_code=201)
def add_expense(plan_id: int, payload: ExpenseIn, db: Session = Depends(get_db), user: User = Depends(require_user)):
    plan = _get_plan(db, plan_id, user)
    if payload.category not in EXPENSE_CATEGORIES:
        raise HTTPException(status_code=422, detail=f"Category must be one of {', '.join(EXPENSE_CATEGORIES)}.")
    db.add(
        Expense(
            plan_id=plan.id,
            title=payload.title.strip(),
            category=payload.category,
            amount=payload.amount,
            spent_on=payload.spent_on or date.today(),
            note=payload.note,
        )
    )
    db.commit()
    db.refresh(plan)
    return _serialize(plan)


@router.delete("/{plan_id}/expenses/{expense_id}")
def delete_expense(plan_id: int, expense_id: int, db: Session = Depends(get_db), user: User = Depends(require_user)):
    plan = _get_plan(db, plan_id, user)
    expense = db.get(Expense, expense_id)
    if expense is None or expense.plan_id != plan.id:
        raise HTTPException(status_code=404, detail="Expense not found.")
    db.delete(expense)
    db.commit()
    db.refresh(plan)
    return _serialize(plan)


@router.get("/{plan_id}/calendar.ics")
def plan_calendar(plan_id: int, db: Session = Depends(get_db), user: User = Depends(require_user)):
    plan = _get_plan(db, plan_id, user)
    ics = build_plan_ics(plan)
    return Response(
        content=ics,
        media_type="text/calendar; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="trace-plan-{plan.id}.ics"'},
    )
