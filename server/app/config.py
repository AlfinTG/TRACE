"""Application settings for TRACE."""
from __future__ import annotations

import os
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[2]
DATA_DIR = Path(os.environ.get("TRACE_DATA_DIR", ROOT_DIR / "data"))
ARTIFACTS_DIR = Path(os.environ.get("TRACE_ARTIFACTS_DIR", ROOT_DIR / "server" / "artifacts"))
WEB_DIST = Path(os.environ.get("TRACE_WEB_DIST", ROOT_DIR / "web" / "dist"))


def _load_dotenv() -> None:
    env_file = ROOT_DIR / ".env"
    if not env_file.exists():
        return
    for line in env_file.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


_load_dotenv()


def database_url() -> str:
    url = os.environ.get("DATABASE_URL", "").strip()
    if not url:
        return f"sqlite:///{ROOT_DIR / 'server' / 'trace.db'}"
    if url.startswith("postgres://"):
        url = url.replace("postgres://", "postgresql://", 1)
    if url.startswith("postgresql://") and not url.startswith("postgresql+psycopg2://"):
        url = url.replace("postgresql://", "postgresql+psycopg2://", 1)
    return url


def is_sqlite() -> bool:
    return database_url().startswith("sqlite")


SESSION_COOKIE = "trace_session"
SESSION_DAYS = int(os.environ.get("TRACE_SESSION_DAYS", "14"))
COOKIE_SECURE = os.environ.get("TRACE_COOKIE_SECURE", "auto").lower()
SEED_ON_START = os.environ.get("TRACE_SEED_ON_START", "1") not in ("0", "false", "False")

DEMO_PATIENT_EMAIL = os.environ.get("TRACE_DEMO_PATIENT_EMAIL", "patient@trace.demo")
DEMO_PATIENT_PASSWORD = os.environ.get("TRACE_DEMO_PATIENT_PASSWORD", "TracePatient#2026")
DEMO_ADMIN_EMAIL = os.environ.get("TRACE_DEMO_ADMIN_EMAIL", "admin@trace.demo")
DEMO_ADMIN_PASSWORD = os.environ.get("TRACE_DEMO_ADMIN_PASSWORD", "TraceAdmin#2026")

LAST_UPDATED = os.environ.get("TRACE_LAST_UPDATED", "20 December 2026")

# Adjustment factors shared by the synthetic data generator and the API.
CITY_FACTORS = {"Indore": 1.00, "Bhopal": 0.96}
HOSPITAL_TYPE_FACTORS = {"government": 0.45, "trust": 0.72, "private": 1.00}
ROOM_CLASS_FACTORS = {"general": 0.55, "semi_private": 1.00, "private": 1.60, "icu": 2.40}
ROOM_CLASS_LABELS = {
    "general": ("General ward", "सामान्य वार्ड"),
    "semi_private": ("Semi-private room", "सेमी-प्राइवेट कमरा"),
    "private": ("Private room", "प्राइवेट कमरा"),
    "icu": ("ICU", "आईसीयू"),
}
HOSPITAL_TYPE_LABELS = {
    "government": ("Government", "सरकारी"),
    "trust": ("Trust", "ट्रस्ट"),
    "private": ("Private", "प्राइवेट"),
}