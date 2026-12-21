"""Database engine, session factory and base class."""
from __future__ import annotations

from collections.abc import Generator

from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import database_url, is_sqlite


class Base(DeclarativeBase):
    pass


def _make_engine():
    url = database_url()
    kwargs = {"pool_pre_ping": True}
    if url.startswith("sqlite"):
        kwargs["connect_args"] = {"check_same_thread": False}
    return create_engine(url, **kwargs)


engine = _make_engine()
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db() -> None:
    from . import models  # noqa: F401  (register tables)

    Base.metadata.create_all(bind=engine)
    # Safe additive migrations for existing SQLite/Postgres tables
    inspector = inspect(engine)
    if "health_profiles" in inspector.get_table_names():
        existing = {col["name"] for col in inspector.get_columns("health_profiles")}
        additions = {
            "city": "VARCHAR(60) DEFAULT 'Indore'",
            "phone": "VARCHAR(30) DEFAULT ''",
            "insurance_provider": "VARCHAR(120) DEFAULT ''",
            "policy_type": "VARCHAR(60) DEFAULT ''",
        }
        with engine.begin() as conn:
            for col_name, col_type in additions.items():
                if col_name not in existing:
                    conn.execute(text(f"ALTER TABLE health_profiles ADD COLUMN {col_name} {col_type}"))
    if "users" in inspector.get_table_names():
        user_cols = {col["name"] for col in inspector.get_columns("users")}
        with engine.begin() as conn:
            if "organization_id" not in user_cols:
                conn.execute(text("ALTER TABLE users ADD COLUMN organization_id INTEGER"))
            if "subscription_tier" not in user_cols:
                conn.execute(text("ALTER TABLE users ADD COLUMN subscription_tier VARCHAR(20) DEFAULT 'free'"))
            if "login_count" not in user_cols:
                conn.execute(text("ALTER TABLE users ADD COLUMN login_count INTEGER DEFAULT 0"))
    if "agent_task_steps" in inspector.get_table_names():
        step_cols = {col["name"] for col in inspector.get_columns("agent_task_steps")}
        if "expected_output" not in step_cols:
            with engine.begin() as conn:
                conn.execute(text("ALTER TABLE agent_task_steps ADD COLUMN expected_output VARCHAR(300) DEFAULT ''"))
    if "agent_sessions" in inspector.get_table_names():
        sess_cols = {col["name"] for col in inspector.get_columns("agent_sessions")}
        if "status" not in sess_cols:
            with engine.begin() as conn:
                conn.execute(text("ALTER TABLE agent_sessions ADD COLUMN status VARCHAR(20) DEFAULT 'active'"))
    if "family_members" in inspector.get_table_names():
        fam_cols = {col["name"] for col in inspector.get_columns("family_members")}
        fam_additions = {
            "blood_group": "VARCHAR(10) DEFAULT ''",
            "allergies": "VARCHAR(300) DEFAULT ''",
            "is_minor": "BOOLEAN DEFAULT 0",
            "consent_granted": "BOOLEAN DEFAULT 1",
            "consent_revoked_at": "DATETIME",
            "updated_at": "DATETIME",
        }
        with engine.begin() as conn:
            for col_name, col_type in fam_additions.items():
                if col_name not in fam_cols:
                    conn.execute(text(f"ALTER TABLE family_members ADD COLUMN {col_name} {col_type}"))
