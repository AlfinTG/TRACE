"""Assistant chat and feedback endpoints."""
from __future__ import annotations

import hashlib

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..database import get_db
from ..models import AssistantFeedback, User
from ..ratelimit import rate_limit

router = APIRouter(prefix="/api/assistant", tags=["assistant"])


@router.post("/chat")
def chat(payload: dict, db: Session = Depends(get_db), user: User | None = Depends(get_current_user)):
    # Minimal placeholder: triage handled by frontend flow; keep endpoint for safety.
    message = str(payload.get("message", "")).strip()
    if not message:
        raise HTTPException(status_code=400, detail="Message required.")
    return {"reply": message, "emergency": False, "specialty": "general_medicine"}


@router.post("/feedback")
def feedback(payload: dict, db: Session = Depends(get_db), user: User | None = Depends(get_current_user)):
    text = str(payload.get("reply_text", ""))
    rating = str(payload.get("rating", "")).lower()
    if rating not in ("up", "down"):
        raise HTTPException(status_code=400, detail="rating must be up or down")
    h = hashlib.sha256(text.encode("utf-8")).hexdigest()
    row = AssistantFeedback(
        user_id=user.id if user else None,
        reply_text_hash=h,
        model_version=str(payload.get("model_version", "")),
        rating=rating,
    )
    db.add(row)
    db.commit()
    return {"ok": True}
