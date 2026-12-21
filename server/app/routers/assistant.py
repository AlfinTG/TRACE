"""Assistant chat route. Safety rules and the trained model live in the ai package."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

import ai

from ..database import get_db
from ..models import AssistantFeedback, Facility, HealthProfile, PriceEntry, TriageLog, User
from ..rate_limit import rate_limit
from ..security import get_current_user, require_user
from ..services.question_intelligence import interpret_query
from ..services.blood_intelligence import (
    classify_blood_subintent,
    parse_blood_component,
    parse_blood_group,
    parse_blood_location,
    search_blood_banks_service,
)
from ..models import BloodDonorProfile, BloodRequest
from sqlalchemy import func

router = APIRouter(prefix="/api/assistant", tags=["assistant"])


class InterpretIn(BaseModel):
    message: str = Field(min_length=2, max_length=1200)


class BloodAssistIn(BaseModel):
    message: str = Field(min_length=2, max_length=1200)
    city: str | None = None
    blood_group: str | None = None
    component: str | None = None


@router.post("/interpret", dependencies=[Depends(rate_limit("assistant_interpret", 60, 60))])
def interpret_assistant_query(payload: InterpretIn, db: Session = Depends(get_db)):
    """Semantic Question Library interpretation for Guided Assistant (free & guest-safe)."""
    res = interpret_query(payload.message.strip(), db, surface="guided_assistant", log_telemetry=True)
    # Enrich blood entity detection directly even on unseen Hinglish/typo variations
    bg = parse_blood_group(payload.message)
    comp = parse_blood_component(payload.message)
    low_m = payload.message.lower()
    is_lab_blood = any(k in low_m for k in ("blood report", "blood reports", "blood test", "blood tests", "blood sugar", "blood pressure", "blood count"))
    if (not is_lab_blood) and (
        bg or comp or any(k in low_m for k in ("blood bank", "donor", "khoon", "rakht", "rakt", "platelets", "plasma", "prbc", "raktkosh"))
        or ("blood" in low_m and not any(k in low_m for k in ("report", "test", "sugar", "pressure")))
    ):
        res["intent"] = "blood_assistance"
        res["sub_intent"] = classify_blood_subintent(payload.message)
        res["recognized"] = True
        res["extracted_entities"].update({"blood_group": bg, "component": comp, **parse_blood_location(payload.message)})
    return res


@router.post("/blood-help", dependencies=[Depends(rate_limit("assistant_blood", 40, 60))])
def assistant_blood_help(
    payload: BloodAssistIn,
    db: Session = Depends(get_db),
    user: User | None = Depends(get_current_user),
):
    """Guided Assistant blood bank, donor, and request-tracking helper."""
    msg = payload.message.strip()
    sub = classify_blood_subintent(msg)
    bg = payload.blood_group or parse_blood_group(msg)
    comp = payload.component or parse_blood_component(msg)
    loc = parse_blood_location(msg)
    city = payload.city or loc["city"]

    if sub == "blood_request_tracking":
        if user is None:
            return {
                "sub_intent": sub,
                "needs_auth": True,
                "reply": "Please sign in to view the live status of your blood assistance requests.",
                "blood_banks": [],
            }
        reqs = db.scalars(select(BloodRequest).where(BloodRequest.user_id == user.id).order_by(BloodRequest.created_at.desc()).limit(5)).all()
        if not reqs:
            return {
                "sub_intent": sub,
                "requests": [],
                "reply": "You don't have any blood assistance requests yet. Tell me the blood group and city to search blood banks or create a request.",
                "blood_banks": [],
            }
        latest = reqs[0]
        return {
            "sub_intent": sub,
            "requests": [
                {"id": r.id, "blood_group": r.blood_group, "component": r.component, "city": r.city, "status": r.status, "hospital_name": r.hospital_name}
                for r in reqs
            ],
            "reply": f"Your latest blood request (#{latest.id} for {latest.blood_group} {latest.component.replace('_', ' ')} in {latest.city}) has status: {latest.status.replace('_', ' ')}.",
            "blood_banks": [],
        }

    target_city = city or "Indore"
    bank_res = search_blood_banks_service(
        db=db,
        city=target_city if not loc["pin_code"] else None,
        pin_code=loc["pin_code"],
        query=loc["hospital_hint"] or msg,
        blood_group=bg,
        component=comp,
        limit=5,
    )

    donor_info = None
    if sub == "donor_discovery" and bg:
        matching_count = db.scalar(
            select(func.count(BloodDonorProfile.id)).where(
                BloodDonorProfile.blood_group == bg,
                func.lower(BloodDonorProfile.city) == target_city.lower(),
                BloodDonorProfile.available == True,  # noqa: E712
                BloodDonorProfile.consent_granted == True,  # noqa: E712
            )
        ) or 0
        donor_info = {
            "blood_group": bg,
            "city": target_city,
            "matching_consented_donors": matching_count,
            "privacy_notice": "Donor phone numbers and addresses remain private. Create a Blood Request to contact consented donors.",
        }

    return {
        "sub_intent": sub,
        "blood_group": bg,
        "component": comp or "whole_blood",
        "city": target_city,
        "urgent": loc["urgent"],
        "donor_info": donor_info,
        **bank_res,
    }


class ChatIn(BaseModel):
    message: str = Field(min_length=2, max_length=1200)
    lang: str | None = "en"
    city: str | None = "Indore"
    history: list[dict] | None = None


@router.post("/chat", dependencies=[Depends(rate_limit("assistant_chat", 40, 60))])
def chat(payload: ChatIn, db: Session = Depends(get_db), user: User | None = Depends(get_current_user)):
    message = payload.message.strip()
    lang = payload.lang if payload.lang in ("en", "hi") else None
    city = (payload.city or "Indore").strip().capitalize()

    profile_context: dict | None = None
    if user is not None:
        prof = db.get(HealthProfile, user.id)
        if prof and prof.consent:
            city = prof.city or city
            profile_context = {
                "age": prof.age,
                "sex": prof.sex,
                "city": city,
                "conditions": prof.conditions,
                "insurance_provider": prof.insurance_provider,
            }

    # Combine current message with up to last 3 patient turns if non-emergency follow-up
    combined_for_model = message
    if payload.history:
        recent = [str(h.get("text") or "").strip() for h in payload.history[-3:] if h.get("role") == "patient" and h.get("text")]
        if recent and len(message.split()) <= 5:
            combined_for_model = f"{recent[-1]}, {message}"

    # Safety red flags always run on raw current message first
    result = ai.predict_specialty(message, lang=lang)
    if not result["emergency"] and combined_for_model != message:
        contextual = ai.predict_specialty(combined_for_model, lang=lang)
        if not contextual["emergency"] and contextual.get("confidence", 0) > result.get("confidence", 0):
            result = contextual

    top = "emergency" if result["emergency"] else result["specialty"]
    log = TriageLog(
        user_id=user.id if user else None,
        query=message[:600],
        language=result.get("language") or (lang or "en"),
        city=city,
        top_specialty=top,
        confidence=float(result.get("confidence") or 0.0),
        emergency=bool(result["emergency"]),
        alternates=result.get("alternates") or [],
    )
    db.add(log)
    db.commit()
    result["log_id"] = log.id
    result["profile_used"] = bool(profile_context)

    if result["emergency"]:
        nearby = list(
            db.scalars(
                select(Facility)
                .where(Facility.city == city, Facility.emergency.is_(True))
                .order_by(Facility.name)
                .limit(2)
            )
        )
        result["nearby_emergency_facilities"] = [
            {"id": f.id, "name": f.name, "area": f.area, "city": f.city, "type": f.type}
            for f in nearby
        ]
        result["suggested_links"] = None
    else:
        matched_facs = [
            f for f in db.scalars(select(Facility).where(Facility.city == city).order_by(Facility.name))
            if result["specialty"] in (f.specialties or [])
        ][:2]
        result["nearby_hospitals"] = [
            {"id": f.id, "name": f.name, "area": f.area, "city": f.city, "type": f.type, "price_band": f.price_band}
            for f in matched_facs
        ]
        # Attach transparent sample price sources for a treatment matching this specialty
        tr = next((t for t in ai.cost_model.load_treatments() if t["specialty"] == result["specialty"]), None)
        if tr and matched_facs:
            pe = db.scalar(
                select(PriceEntry).where(PriceEntry.facility_id == matched_facs[0].id, PriceEntry.treatment_slug == tr["slug"])
            )
            result["source_citation"] = {
                "treatment_id": tr["slug"],
                "treatment_name": tr["name"],
                "hospital_name": matched_facs[0].name,
                "sample_price": pe.price if pe else None,
                "basis": pe.basis if pe else tr["anchor_short"],
                "is_verified_quote": False,
            }
        result["suggested_links"] = {
            "specialty": result["specialty"],
            "hospitals": f"/hospitals?specialty={result['specialty']}&city={city}",
            "estimator": f"/estimator?city={city.lower()}",
            "plans": f"/plans?city={city.lower()}",
        }
    return result


class FeedbackIn(BaseModel):
    triage_log_id: int | None = None
    question: str = Field(default="", max_length=600)
    vote: str
    comment: str = Field(default="", max_length=500)
    model_version: str = Field(default="v2", max_length=40)


@router.post("/feedback")
def submit_feedback(
    payload: FeedbackIn,
    db: Session = Depends(get_db),
    user: User = Depends(require_user),
):
    vote = payload.vote.strip().lower()
    if vote not in ("up", "down"):
        raise HTTPException(status_code=422, detail="vote must be up or down.")
    row = AssistantFeedback(
        user_id=user.id,
        triage_log_id=payload.triage_log_id,
        question=payload.question.strip(),
        vote=vote,
        comment=payload.comment.strip(),
        model_version=payload.model_version.strip() or "v2",
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return {"saved": True, "id": row.id, "vote": row.vote}
