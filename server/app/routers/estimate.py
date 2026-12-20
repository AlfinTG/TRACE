"""Cost estimator and hospital comparison routes."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

import ai

from ..database import get_db
from ..models import EstimateLog, Facility, User
from ..security import get_current_user
from ..services.geo import default_area, find_area, haversine_km

router = APIRouter(prefix="/api", tags=["estimator"])

WEIGHTS = {
    "lowest_cost": {"cost": 0.70, "distance": 0.15, "match": 0.15},
    "nearest": {"cost": 0.20, "distance": 0.60, "match": 0.20},
    "best_match": {"cost": 0.25, "distance": 0.25, "match": 0.50},
}
PRIORITY_LABELS = {
    "lowest_cost": ("Lowest cost first", "सबसे कम खर्च पहले"),
    "nearest": ("Nearest first", "सबसे नज़दीक पहले"),
    "best_match": ("Best specialty match first", "सबसे सही विभाग पहले"),
}


class EstimateIn(BaseModel):
    treatment_id: str
    city: str = "indore"
    hospital_type: str = "private"
    room_class: str = "semi_private"


class CompareIn(BaseModel):
    treatment_id: str
    hospital_ids: list[int] = Field(min_length=2, max_length=3)
    priority: str = "lowest_cost"
    city: str = "indore"
    room_class: str = "semi_private"
    area_id: str | None = None


@router.post("/estimate")
def estimate(payload: EstimateIn, db: Session = Depends(get_db), user: User | None = Depends(get_current_user)):
    try:
        result = ai.estimate_cost(payload.treatment_id, payload.city, payload.hospital_type, payload.room_class)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    db.add(
        EstimateLog(
            user_id=user.id if user else None,
            treatment_slug=result["treatment_id"],
            city=result["city"],
            hospital_type=result["hospital_type"],
            room_class=result["room_class"],
            low=result["low"],
            mid=result["mid"],
            high=result["high"],
            confidence=result["confidence"],
        )
    )
    db.commit()
    return result


def _facility_brief(facility: Facility) -> dict:
    return {
        "id": facility.id,
        "name": facility.name,
        "kind": facility.kind,
        "city": facility.city,
        "area": facility.area,
        "address": facility.address,
        "type": facility.type,
        "price_band": facility.price_band,
        "price_index": facility.price_index,
        "emergency": facility.emergency,
        "specialties": facility.specialties or [],
        "services": facility.services or [],
        "lat": facility.lat,
        "lon": facility.lon,
    }


@router.post("/compare")
def compare(payload: CompareIn, db: Session = Depends(get_db)):
    if payload.priority not in WEIGHTS:
        raise HTTPException(status_code=422, detail="priority must be lowest_cost, nearest or best_match.")
    ids = list(dict.fromkeys(payload.hospital_ids))
    if len(ids) < 2 or len(ids) > 3:
        raise HTTPException(status_code=422, detail="Pick 2 or 3 different hospitals to compare.")
    try:
        treatment = ai.cost_model.get_treatment(payload.treatment_id)
        city_name = ai.cost_model.normalize_city(payload.city)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    facilities = list(db.scalars(select(Facility).where(Facility.id.in_(ids))))
    if len(facilities) != len(ids):
        raise HTTPException(status_code=404, detail="One or more hospitals were not found.")

    area = find_area(payload.area_id) or default_area(city_name)
    weights = WEIGHTS[payload.priority]
    rows = []
    for fac in facilities:
        try:
            est = ai.estimate_cost(payload.treatment_id, fac.city, fac.type, payload.room_class)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc))
        index = float(fac.price_index or 1.0)
        est_low = int(round(est["low"] * index / 10) * 10)
        est_mid = int(round(est["mid"] * index / 10) * 10)
        est_high = int(round(est["high"] * index / 10) * 10)
        distance = round(haversine_km(area["lat"], area["lon"], fac.lat, fac.lon), 1)
        has_specialty = treatment["specialty"] in (fac.specialties or [])
        has_general = "general_medicine" in (fac.specialties or [])
        match_score = 1.0 if has_specialty else (0.45 if has_general else 0.1)
        rows.append(
            {
                "facility": _facility_brief(fac),
                "estimate": {
                    "low": est_low,
                    "mid": est_mid,
                    "high": est_high,
                    "confidence": est["confidence"],
                    "room_class": est["room_class"],
                    "price_index": index,
                    "room_note": est.get("room_note"),
                },
                "distance_km": distance,
                "distance_method": "straight line from area centre",
                "area": {"id": area["id"], "name": area["name"], "name_hi": area.get("name_hi", area["name"])},
                "specialty_match": has_specialty,
                "general_medicine": has_general,
                "match_score": match_score,
                "services": fac.services or [],
                "emergency": fac.emergency,
            }
        )

    min_cost = min(r["estimate"]["mid"] for r in rows)
    min_dist = min(r["distance_km"] for r in rows) or 0.1
    max_cost = max(r["estimate"]["mid"] for r in rows)

    for r in rows:
        cost_norm = min_cost / r["estimate"]["mid"] if r["estimate"]["mid"] else 0.0
        dist_norm = max(0.0, min(1.0, min_dist / max(r["distance_km"], 0.1)))
        match_norm = r["match_score"]
        breakdown = {
            "cost": round(cost_norm * 100, 1),
            "distance": round(dist_norm * 100, 1),
            "match": round(match_norm * 100, 1),
            "weighted_cost": round(cost_norm * weights["cost"] * 100, 1),
            "weighted_distance": round(dist_norm * weights["distance"] * 100, 1),
            "weighted_match": round(match_norm * weights["match"] * 100, 1),
        }
        score = breakdown["weighted_cost"] + breakdown["weighted_distance"] + breakdown["weighted_match"]
        r["score_breakdown"] = breakdown
        r["score"] = round(score, 1)

    if payload.priority == "lowest_cost":
        ranked = sorted(rows, key=lambda r: (r["estimate"]["mid"], -r["score"]))
    elif payload.priority == "nearest":
        ranked = sorted(rows, key=lambda r: (r["distance_km"], -r["score"]))
    else:
        ranked = sorted(rows, key=lambda r: (-r["match_score"], r["estimate"]["mid"]))
    specialty_en = ai.SPECIALTIES[treatment["specialty"]]["name"]
    specialty_hi = ai.SPECIALTIES[treatment["specialty"]]["name_hi"]
    weight_text_en = f"Cost {int(weights['cost'] * 100)}%, distance {int(weights['distance'] * 100)}%, specialty match {int(weights['match'] * 100)}%."
    weight_text_hi = f"खर्च {int(weights['cost'] * 100)}%, दूरी {int(weights['distance'] * 100)}%, विभाग मेल {int(weights['match'] * 100)}%।"

    for rank, r in enumerate(ranked, start=1):
        fac = r["facility"]
        why_en: list[str] = []
        why_hi: list[str] = []
        cost = r["estimate"]["mid"]
        if cost == min_cost and max_cost > min_cost:
            why_en.append(f"Lowest estimated total among the {len(ranked)}: ₹{cost:,}.")
            why_hi.append(f"{len(ranked)} में सबसे कम अनुमानित कुल खर्च: ₹{cost:,}।")
        elif cost == min_cost:
            why_en.append(f"Same lowest estimated total as the other option: ₹{cost:,}.")
            why_hi.append(f"दूसरे विकल्प जितना ही सबसे कम अनुमानित खर्च: ₹{cost:,}।")
        else:
            diff = cost - min_cost
            why_en.append(f"Estimated total is ₹{diff:,} more than the lowest option.")
            why_hi.append(f"अनुमानित कुल खर्च सबसे सस्ते विकल्प से ₹{diff:,} ज़्यादा है।")
        why_en.append(f"{r['distance_km']} km from {area['name']} (straight line on sample coordinates).")
        why_hi.append(f"{area.get('name_hi', area['name'])} से {r['distance_km']} किमी दूर (नमूना नक्शे पर सीधी दूरी)।")
        if r["specialty_match"]:
            why_en.append(f"Has a {specialty_en.lower()} department listed.")
            why_hi.append(f"यहाँ {specialty_hi} की सुविधा सूचीबद्ध है।")
        elif r["general_medicine"]:
            why_en.append(f"No {specialty_en.lower()} department listed. General medicine can guide the first visit.")
            why_hi.append(f"{specialty_hi} सूचीबद्ध नहीं है। पहली मुलाकात के लिए सामान्य चिकित्सा मार्गदर्शन दे सकती है।")
        else:
            why_en.append(f"No {specialty_en.lower()} or general medicine department listed. Check before you go.")
            why_hi.append(f"न {specialty_hi} न सामान्य चिकित्सा सूचीबद्ध है। जाने से पहले पुष्टि करें।")
        has_emergency = bool(r["emergency"])
        why_en.append("Emergency service listed." if has_emergency else "No emergency service listed. Check before you go.")
        why_hi.append("इमरजेंसी सेवा सूचीबद्ध है।" if has_emergency else "इमरजेंसी सेवा सूचीबद्ध नहीं है। जाने से पहले पुष्टि करें।")
        index = r["estimate"]["price_index"]
        if index < 0.99:
            why_en.append(f"Sample price index {index:.2f}: below the city private baseline in the sample data.")
            why_hi.append(f"नमूना मूल्य सूचकांक {index:.2f}: नमूना डेटा में शहर के प्राइवेट आधार से कम।")
        elif index > 1.01:
            why_en.append(f"Sample price index {index:.2f}: above the city private baseline in the sample data.")
            why_hi.append(f"नमूना मूल्य सूचकांक {index:.2f}: नमूना डेटा में शहर के प्राइवेट आधार से ज़्यादा।")
        why_en.append(f"Rank {rank} because your priority weights are: {weight_text_en}")
        why_hi.append(f"आपकी प्राथमिकता के भार: {weight_text_hi} इसलिए यह {rank} स्थान पर है।")
        r["rank"] = rank
        r["why_en"] = why_en
        r["why_hi"] = why_hi

    return {
        "treatment": {"id": treatment["slug"], "name": treatment["name"], "name_hi": treatment["name_hi"], "specialty": treatment["specialty"], "specialty_name": specialty_en, "specialty_hi": specialty_hi},
        "city": city_name,
        "room_class": ranked[0]["estimate"]["room_class"] if ranked else payload.room_class,
        "area": {"id": area["id"], "name": area["name"], "name_hi": area.get("name_hi", area["name"]), "note": "Approximate area centre used for distance."},
        "priority": payload.priority,
        "priority_label": PRIORITY_LABELS[payload.priority][0],
        "priority_label_hi": PRIORITY_LABELS[payload.priority][1],
        "weights": weights,
        "weights_all": WEIGHTS,
        "weights_note": "Each factor is scored from 0 to 100 inside this shortlist: cost is lowest divided by this total, distance is nearest divided by this distance, match is 100 for the treatment specialty, 45 for general medicine only, 10 otherwise. The score is the weighted sum. No hidden model is used for ranking.",
        "distance_note": "Distance is a straight line from the area centre on sample coordinates. It is not a road route.",
        "results": ranked,
        "disclaimer": ai.DISCLAIMER_EN,
        "disclaimer_hi": ai.DISCLAIMER_HI,
        "estimate_disclaimer": "Estimates are indicative synthetic samples, not hospital quotes.",
    }
