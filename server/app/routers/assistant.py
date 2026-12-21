"""Assistant chat route. Safety rules and the trained model live in the ai package."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

import ai

from ..database import get_db
from ..ratelimit import rate_limit
import hashlib

from ..models import AssistantFeedback, TriageLog, User
from ..security import get_current_user

router = APIRouter(prefix="/api/assistant", tags=["assistant"])


class ChatIn(BaseModel):
    message: str = Field(min_length=2, max_length=1200)
    lang: str | None = "en"
    city: str | None = "Indore"


@router.post("/chat")
def chat(payload: ChatIn, request: Request, db: Session = Depends(get_db), user: User | None = Depends(get_current_user)):
    rate_limit(request, "assistant", 30, 60)
    message = payload.message.strip()
    lang = payload.lang if payload.lang in ("en", "hi") else None
    result = ai.predict_specialty(message, lang=lang)
    top = "emergency" if result["emergency"] else result["specialty"]
    log = TriageLog(
        user_id=user.id if user else None,
        query=message[:600],
        language=result.get("language") or (lang or "en"),
        city=(payload.city or "Indore").capitalize(),
        top_specialty=top,
        confidence=float(result.get("confidence") or 0.0),
        emergency=bool(result["emergency"]),
        alternates=result.get("alternates") or [],
    )
    db.add(log)
    db.commit()
    result["log_id"] = log.id
    result["suggested_links"] = None if result["emergency"] else {
        "specialty": result["specialty"],
        "hospitals": f"/hospitals?specialty={result['specialty']}&city=Indore",
        "estimator": "/estimator",
    }
    return result


class FeedbackIn(BaseModel):
    reply_text: str = Field(min_length=1, max_length=4000)
    rating: str = Field(pattern="^(up|down)$")
    model_version: str | None = None


@router.post("/feedback", status_code=201)
def feedback(payload: FeedbackIn, db: Session = Depends(get_db), user: User | None = Depends(get_current_user)):
    version = payload.model_version or "triage-v1"
    digest = hashlib.sha256(payload.reply_text.encode("utf-8")).hexdigest()
    row = AssistantFeedback(
        user_id=user.id if user else None,
        reply_text_hash=digest,
        model_version=version,
        rating=payload.rating,
    )
    db.add(row)
    db.commit()
    return {"ok": True, "id": row.id}
