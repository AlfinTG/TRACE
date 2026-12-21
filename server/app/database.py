"""Database engine, session factory and base class."""
from __future__ import annotations

from collections.abc import Generator

from sqlalchemy import create_engine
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
    # Lightweight migration for existing databases: add new columns if missing.
    try:
        from sqlalchemy import inspect, text
        insp = inspect(engine)
        with engine.begin() as conn:
            if "audit_logs" in insp.get_table_names():
                cols = {c["name"] for c in insp.get_columns("audit_logs")}
                for col, ddl in (
                    ("table_name", "VARCHAR(80) DEFAULT ''"),
                    ("field", "VARCHAR(80) DEFAULT ''"),
                    ("old_value", "TEXT DEFAULT ''"),
                    ("new_value", "TEXT DEFAULT ''"),
                ):
                    if col not in cols:
                        try:
                            conn.execute(text(f"ALTER TABLE audit_logs ADD COLUMN {col} {ddl}"))
                        except Exception:
                            pass
    except Exception:
        pass
