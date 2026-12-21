"""Public shortlist store for compare share links.

POST /api/shortlist saves a payload and returns a token.
GET /api/shortlist/{token} reads it back (anyone, signed out).
"""
from __future__ import annotations

import json
import secrets

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Shortlist, User
from ..security import get_current_user

router = APIRouter(prefix="/api/shortlist", tags=["shortlist"])


@router.post("", status_code=201)
async def create_shortlist(request: Request, db: Session = Depends(get_db), user: User | None = Depends(get_current_user)):
    try:
        body = await request.json()
    except Exception:
        body = {}
    token = secrets.token_urlsafe(24)
    row = Shortlist(token=token, user_id=user.id if user else None, payload=json.dumps(body))
    db.add(row)
    db.commit()
    return {"token": token, "url": f"/shortlist/{token}"}


@router.get("/{token}")
def read_shortlist(token: str, db: Session = Depends(get_db)):
    row = db.scalar(select(Shortlist).where(Shortlist.token == token))
    if row is None:
        raise HTTPException(status_code=404, detail="This shortlist is not available.")
    try:
        data = json.loads(row.payload)
    except (ValueError, TypeError):
        data = None
    return {"token": token, "data": data, "created_at": row.created_at.isoformat() if row.created_at else None}
