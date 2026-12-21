"""Encrypted private document storage, magic-byte validation, and signed temporary access tokens."""
from __future__ import annotations

import base64
import hashlib
import hmac
import io
import os
import secrets
import time
from pathlib import Path

from cryptography.fernet import Fernet
from PIL import Image

from ...config import ROOT_DIR

MAX_DOCUMENT_BYTES = int(os.environ.get("TRACE_DOC_MAX_BYTES", str(10 * 1024 * 1024)))  # 10 MB default
DOCS_UPLOAD_ROOT = (ROOT_DIR / "server" / "uploads" / "documents").resolve()
_KEY_FILE = (ROOT_DIR / "server" / "uploads" / ".doc_key").resolve()

ALLOWED_EXTENSIONS = {".pdf", ".jpg", ".jpeg", ".png"}
ALLOWED_MIMES = {
    "application/pdf",
    "image/jpeg",
    "image/jpg",
    "image/png",
}

_SUSPICIOUS_PATTERNS = (
    b"/JavaScript",
    b"/JS ",
    b"/Launch",
    b"<script",
    b"MZ\x90\x00",
)


def _get_fernet() -> Fernet:
    env_key = os.environ.get("TRACE_DOC_ENCRYPTION_KEY", "").strip()
    if env_key:
        return Fernet(env_key.encode("utf-8"))
    _KEY_FILE.parent.mkdir(parents=True, exist_ok=True)
    if _KEY_FILE.exists():
        key = _KEY_FILE.read_bytes().strip()
    else:
        key = Fernet.generate_key()
        _KEY_FILE.write_bytes(key)
        try:
            os.chmod(_KEY_FILE, 0o600)
        except OSError:
            pass
    return Fernet(key)


def _signing_secret() -> bytes:
    secret = os.environ.get("TRACE_DOC_SIGNING_SECRET", "").strip()
    if secret:
        return secret.encode("utf-8")
    return _get_fernet()._signing_key if hasattr(_get_fernet(), "_signing_key") else b"trace-doc-signing-fallback"


def compute_sha256(raw: bytes) -> str:
    return hashlib.sha256(raw).hexdigest()


def validate_document_bytes(filename: str, content_type: str | None, raw: bytes) -> tuple[str, str]:
    """Verify file size, extension, MIME type, magic signature, and basic safety."""
    if not raw or len(raw) == 0:
        raise ValueError("Uploaded file is empty.")
    if len(raw) > MAX_DOCUMENT_BYTES:
        mb = MAX_DOCUMENT_BYTES // (1024 * 1024)
        raise ValueError(f"File exceeds the {mb} MB limit.")

    safe_name = Path(filename or "document").name
    ext = Path(safe_name).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise ValueError("Unsupported format. Please upload PDF, JPG, JPEG, or PNG.")

    mime = (content_type or "").split(";")[0].strip().lower()
    if mime and mime != "application/octet-stream" and mime not in ALLOWED_MIMES:
        raise ValueError("Unsupported MIME type. Only PDF, JPG, JPEG, and PNG are allowed.")

    # Magic-byte verification
    if ext == ".pdf":
        if not raw.lstrip().startswith(b"%PDF-"):
            raise ValueError("File signature does not match a valid PDF document.")
        resolved_mime = "application/pdf"
    elif ext in (".jpg", ".jpeg"):
        if not raw.startswith(b"\xff\xd8\xff"):
            raise ValueError("File signature does not match a valid JPEG image.")
        try:
            with Image.open(io.BytesIO(raw)) as img:
                img.verify()
        except Exception as exc:
            raise ValueError("Uploaded JPEG image appears corrupted.") from exc
        resolved_mime = "image/jpeg"
    else:  # .png
        if not raw.startswith(b"\x89PNG\r\n\x1a\n"):
            raise ValueError("File signature does not match a valid PNG image.")
        try:
            with Image.open(io.BytesIO(raw)) as img:
                img.verify()
        except Exception as exc:
            raise ValueError("Uploaded PNG image appears corrupted.") from exc
        resolved_mime = "image/png"

    # Basic active-content / malware signature scan
    head_sample = raw[:65536]
    for pattern in _SUSPICIOUS_PATTERNS:
        if pattern in head_sample:
            raise ValueError("Security check rejected active or executable content inside the file.")

    return safe_name, resolved_mime


def store_encrypted_bytes(user_id: int, ext: str, raw: bytes) -> str:
    """Encrypt bytes with Fernet and write to private per-user directory."""
    user_dir = (DOCS_UPLOAD_ROOT / str(user_id)).resolve()
    user_dir.mkdir(parents=True, exist_ok=True)
    key_name = f"{secrets.token_hex(16)}{ext}.enc"
    target = (user_dir / key_name).resolve()
    target.relative_to(DOCS_UPLOAD_ROOT)
    token = _get_fernet().encrypt(raw)
    target.write_bytes(token)
    return f"{user_id}/{key_name}"


def read_encrypted_bytes(storage_key: str) -> bytes:
    """Decrypt stored document bytes after path-traversal check."""
    target = (DOCS_UPLOAD_ROOT / storage_key).resolve()
    target.relative_to(DOCS_UPLOAD_ROOT)
    if not target.is_file():
        raise FileNotFoundError("Encrypted document file not found.")
    return _get_fernet().decrypt(target.read_bytes())


def delete_encrypted_bytes(storage_key: str) -> None:
    if not storage_key:
        return
    try:
        target = (DOCS_UPLOAD_ROOT / storage_key).resolve()
        target.relative_to(DOCS_UPLOAD_ROOT)
        if target.is_file():
            target.unlink(missing_ok=True)
    except Exception:
        pass


def create_signed_file_token(doc_id: int, user_id: int, ttl_seconds: int = 300) -> tuple[str, int]:
    """Create a short-lived HMAC token for preview/download without exposing permanent URLs."""
    exp = int(time.time()) + ttl_seconds
    payload = f"{doc_id}:{user_id}:{exp}".encode("utf-8")
    sig = hmac.new(_signing_secret(), payload, hashlib.sha256).hexdigest()
    token = base64.urlsafe_b64encode(f"{doc_id}:{user_id}:{exp}:{sig}".encode("utf-8")).decode("ascii")
    return token, exp


def verify_signed_file_token(token: str, doc_id: int) -> int | None:
    """Verify temporary file token and return authorized user_id, or None if invalid/expired."""
    try:
        decoded = base64.urlsafe_b64decode(token.encode("ascii")).decode("utf-8")
        t_doc, t_user, t_exp, t_sig = decoded.split(":", 3)
        if int(t_doc) != doc_id or int(t_exp) < int(time.time()):
            return None
        payload = f"{t_doc}:{t_user}:{t_exp}".encode("utf-8")
        expected = hmac.new(_signing_secret(), payload, hashlib.sha256).hexdigest()
        if not hmac.compare_digest(t_sig, expected):
            return None
        return int(t_user)
    except Exception:
        return None
