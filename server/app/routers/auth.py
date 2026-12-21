"""Auth routes: register, login, logout, me."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, EmailStr, Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import AdminAuditLog, AuthSession, User
from ..rate_limit import rate_limit
from ..security import clear_session_cookie, create_session, get_current_user, hash_password, set_session_cookie, verify_password

router = APIRouter(prefix="/api/auth", tags=["auth"])


class RegisterIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)

    @field_validator("password")
    @classmethod
    def password_strength(cls, v: str) -> str:
        if not any(c.isalpha() for c in v) or not any(c.isdigit() for c in v):
            raise ValueError("Password must contain at least one letter and one number.")
        return v


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


def user_public(user: User, auth_session_id: str | None = None, is_first_login: bool = False) -> dict:
    return {
        "id": user.id,
        "name": user.name,
        "email": user.email,
        "role": user.role,
        "subscription_tier": getattr(user, "subscription_tier", "free"),
        "organization_id": user.organization_id,
        "auth_session_id": auth_session_id,
        "is_first_login": is_first_login,
        "created_at": user.created_at.isoformat() if user.created_at else None,
    }


def _session_id_for_token(db: Session, token: str | None) -> str | None:
    if not token:
        return None
    import hashlib

    row = db.scalar(select(AuthSession).where(AuthSession.token_hash == hashlib.sha256(token.encode()).hexdigest()))
    return row.token_hash[:16] if row else None


@router.post("/register", status_code=status.HTTP_201_CREATED, dependencies=[Depends(rate_limit("auth_register", 10, 60))])
def register(payload: RegisterIn, request: Request, response: Response, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    if db.scalar(select(User).where(User.email == email)) is not None:
        raise HTTPException(status_code=409, detail="An account with this email already exists. Sign in instead.")
    user = User(email=email, name=payload.name.strip(), password_hash=hash_password(payload.password), role="patient", login_count=1)
    db.add(user)
    db.commit()
    db.refresh(user)
    token = create_session(db, user)
    set_session_cookie(response, request, token)
    return {"user": user_public(user, auth_session_id=_session_id_for_token(db, token), is_first_login=True)}


@router.post("/login", dependencies=[Depends(rate_limit("auth_login", 20, 60))])
def login(payload: LoginIn, request: Request, response: Response, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    user = db.scalar(select(User).where(User.email == email))
    if user is None or not verify_password(payload.password, user.password_hash):
        db.add(
            AdminAuditLog(
                admin_email=email[:120],
                modified_table="auth",
                record_id=str(user.id) if user else "unknown",
                operation="login_failed",
                previous_value=None,
                new_value={"client": request.client.host if request.client else "unknown"},
            )
        )
        db.commit()
        raise HTTPException(status_code=401, detail="Email or password is not correct.")
    user.login_count = (user.login_count or 0) + 1
    db.commit()
    token = create_session(db, user)
    set_session_cookie(response, request, token)
    return {"user": user_public(user, auth_session_id=_session_id_for_token(db, token), is_first_login=(user.login_count <= 1))}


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
def me(request: Request, db: Session = Depends(get_db), user: User | None = Depends(get_current_user)):
    from ..config import SESSION_COOKIE

    if user is None:
        raise HTTPException(status_code=401, detail="Not signed in.")
    sess_id = _session_id_for_token(db, request.cookies.get(SESSION_COOKIE))
    return {"user": user_public(user, auth_session_id=sess_id, is_first_login=(user.login_count or 0) <= 1)}
