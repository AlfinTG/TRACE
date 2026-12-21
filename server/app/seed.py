"""Seed users, facilities, sample price entries and a demo care plan.

Run from the server folder:
    python -m app.seed
"""
from __future__ import annotations

import json
from datetime import date, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

import ai

from .config import (
    DATA_DIR,
    DEMO_ADMIN_EMAIL,
    DEMO_ADMIN_PASSWORD,
    DEMO_PATIENT_EMAIL,
    DEMO_PATIENT_PASSWORD,
)
from .database import SessionLocal, init_db
from .models import CarePlan, Facility, PlanItem, PriceEntry, User
from .security import hash_password

AUTO_SCHEDULE = {
    "consultation": ("consultation", 2),
    "diagnostics": ("test", 4),
    "procedure": ("procedure", 7),
    "room": ("other", 7),
    "medicines": ("other", 10),
    "follow_up": ("follow_up", 14),
}


def seed_users(db: Session) -> dict:
    created = {}
    for email, name, password, role in [
        (DEMO_PATIENT_EMAIL, "Demo Patient", DEMO_PATIENT_PASSWORD, "patient"),
        (DEMO_ADMIN_EMAIL, "TRACE Admin", DEMO_ADMIN_PASSWORD, "admin"),
        ("staff@trace.demo", "TRACE Staff", "TraceStaff#2026", "staff"),
    ]:
        existing = db.scalar(select(User).where(User.email == email))
        if existing is None:
            db.add(User(email=email, name=name, password_hash=hash_password(password), role=role))
            created[role] = email
    db.commit()
    return created


def seed_facilities(db: Session) -> int:
    if (db.scalar(select(func.count(Facility.id))) or 0) > 0:
        return 0
    data = json.loads((DATA_DIR / "facilities.json").read_text(encoding="utf-8"))
    for row in data["facilities"]:
        db.add(
            Facility(
                name=row["name"],
                kind=row.get("kind", "hospital"),
                city=row["city"],
                area=row["area"],
                address=row["address"],
                lat=row["lat"],
                lon=row["lon"],
                type=row["type"],
                price_band=row.get("price_band", "standard"),
                price_index=row.get("price_index", 1.0),
                emergency=row.get("emergency", False),
                specialties=row.get("specialties", []),
                services=row.get("services", []),
                description=row.get("description", ""),
                doctors=row.get("doctors", []),
            )
        )
    db.commit()
    return len(data["facilities"])


def seed_prices(db: Session) -> int:
    if (db.scalar(select(func.count(PriceEntry.id))) or 0) > 0:
        return 0
    facilities = list(db.scalars(select(Facility).order_by(Facility.id)))
    count = 0
    for fac in facilities:
        for treatment_id in ai.TREATMENT_IDS:
            est = ai.estimate_cost(treatment_id, fac.city, fac.type, "semi_private")
            price = int(round(est["mid"] * float(fac.price_index or 1.0) / 10.0) * 10)
            db.add(
                PriceEntry(
                    facility_id=fac.id,
                    treatment_slug=treatment_id,
                    price=price,
                    basis="Synthetic sample price: ML estimate x sample facility price index",
                )
            )
            count += 1
    db.commit()
    return count


def seed_demo_plan(db: Session) -> bool:
    patient = db.scalar(select(User).where(User.email == DEMO_PATIENT_EMAIL))
    if patient is None:
        return False
    existing = db.scalar(select(func.count(CarePlan.id)).where(CarePlan.user_id == patient.id)) or 0
    if existing:
        return False
    facility = db.scalar(select(Facility).where(Facility.name.like("Shalby%")))
    if facility is None:
        facility = db.scalar(select(Facility).order_by(Facility.id))
    if facility is None:
        return False
    est = ai.estimate_cost("knee_replacement", facility.city, facility.type, "semi_private")
    index = float(facility.price_index or 1.0)
    today = date.today()
    plan = CarePlan(
        user_id=patient.id,
        title="Knee replacement for my father",
        patient_relation="Father",
        treatment_slug="knee_replacement",
        city=facility.city,
        facility_id=facility.id,
        facility_name=facility.name,
        target_date=today + timedelta(days=14),
        budget=int(round(est["mid"] * index / 10) * 10),
        notes="Sample demo plan. Check implant brand and physiotherapy charges in writing.",
    )
    db.add(plan)
    db.flush()
    for item in est["items"]:
        kind, offset = AUTO_SCHEDULE.get(item["key"], ("other", 7))
        db.add(
            PlanItem(
                plan_id=plan.id,
                kind=kind,
                title=item["label"],
                planned_amount=int(round(item["mid"] * index / 10) * 10),
                due_date=today + timedelta(days=offset),
            )
        )
    db.commit()
    return True


def migrate_roles(db: Session) -> int:
    """Backfill role for existing users; keeps demo accounts working."""
    count = 0
    for user in db.scalars(select(User)):
        if not user.role:
            user.role = "patient"
            count += 1
    # Keep demo accounts' roles correct even if they were changed.
    for email, role in [(DEMO_PATIENT_EMAIL, "patient"), (DEMO_ADMIN_EMAIL, "admin")]:
        u = db.scalar(select(User).where(User.email == email))
        if u is not None and u.role != role:
            u.role = role
            count += 1
    db.commit()
    return count


def seed_database(db: Session) -> dict:
    users = seed_users(db)
    migrate_roles(db)
    facilities = seed_facilities(db)
    prices = seed_prices(db)
    demo_plan = seed_demo_plan(db)
    return {"users_created": users, "facilities_created": facilities, "prices_created": prices, "demo_plan_created": demo_plan}


def main() -> None:
    init_db()
    with SessionLocal() as db:
        summary = seed_database(db)
        print("Seed done:", summary)
        print(f"Facilities: {db.scalar(select(func.count(Facility.id)))}")
        print(f"Price entries: {db.scalar(select(func.count(PriceEntry.id)))}")
        print(f"Users: {db.scalar(select(func.count(User.id)))}")


if __name__ == "__main__":
    main()
