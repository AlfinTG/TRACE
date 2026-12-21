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
