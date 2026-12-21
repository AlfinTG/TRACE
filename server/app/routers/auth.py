"""Auth routes: register, login, logout, me."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import AuthSession, User
from ..security import clear_session_cookie, create_session, get_current_user, hash_password, set_session_cookie, verify_password

router = APIRouter(prefix="/api/auth", tags=["auth"])


class RegisterIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


def user_public(user: User) -> dict:
    return {
        "id": user.id,
        "name": user.name,
        "email": user.email,
        "role": user.role,
        "subscription_tier": getattr(user, "subscription_tier", "free"),
        "organization_id": user.organization_id,
        "created_at": user.created_at.isoformat() if user.created_at else None,
    }


@router.post("/register", status_code=status.HTTP_201_CREATED)
def register(payload: RegisterIn, request: Request, response: Response, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    if db.scalar(select(User).where(User.email == email)) is not None:
        raise HTTPException(status_code=409, detail="An account with this email already exists. Sign in instead.")
    user = User(email=email, name=payload.name.strip(), password_hash=hash_password(payload.password), role="patient")
    db.add(user)
    db.commit()
    db.refresh(user)
    token = create_session(db, user)
    set_session_cookie(response, request, token)
    return {"user": user_public(user)}


@router.post("/login")
def login(payload: LoginIn, request: Request, response: Response, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    user = db.scalar(select(User).where(User.email == email))
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Email or password is not correct.")
    token = create_session(db, user)
    set_session_cookie(response, request, token)
    return {"user": user_public(user)}


@router.post("/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    from ..config import SESSION_COOKIE
    from ..models import AgentSession
    import hashlib

    token = request.cookies.get(SESSION_COOKIE)
    if token:
        row = db.scalar(select(AuthSession).where(AuthSession.token_hash == hashlib.sha256(token.encode()).hexdigest()))
        if row is not None:
            db.query(AgentSession).filter(AgentSession.user_id == row.user_id, AgentSession.status == "active").update(
                {"status": "closed"}
            )
            db.delete(row)
            db.commit()
    clear_session_cookie(response)
    return {"ok": True}


@router.get("/me")
def me(user: User | None = Depends(get_current_user)):
    if user is None:
        raise HTTPException(status_code=401, detail="Not signed in.")
    return {"user": user_public(user)}
