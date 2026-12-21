"""Universal Healthcare Document Intelligence API routes."""
from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import desc
from sqlalchemy.orm import Session

from ..database import SessionLocal, get_db
from ..models import DocumentAccessLog, FamilyMember, MedicalDocument, User
from ..rate_limit import rate_limit
from ..security import get_current_user, require_user
from ..services.document_intelligence import (
    ALLOWED_EXTENSIONS,
    DOCUMENT_CATEGORIES,
    MAX_DOCUMENT_BYTES,
    ask_document_question,
    compare_documents,
    compute_sha256,
    create_signed_file_token,
    delete_encrypted_bytes,
    process_document_record,
    read_encrypted_bytes,
    store_encrypted_bytes,
    validate_document_bytes,
    verify_signed_file_token,
)

router = APIRouter(prefix="/api/documents", tags=["documents"])


def _require_premium(user: User = Depends(require_user)) -> User:
    if user.subscription_tier != "premium" and user.role not in ("staff", "admin"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Document Intelligence requires a TRACE Premium subscription. Free Report Reader and Bill Check remain available.",
        )
    return user


def _audit(db: Session, user_id: int, doc_id: int | None, action: str, detail: str = "") -> None:
    """Record privacy-safe access log (never store medical contents in logs)."""
    db.add(DocumentAccessLog(user_id=user_id, document_id=doc_id, action=action, detail=detail[:230]))
    db.commit()


def _get_owned_doc(db: Session, doc_id: int, user: User) -> MedicalDocument:
    doc = db.get(MedicalDocument, doc_id)
    if doc is None or doc.user_id != user.id:
        raise HTTPException(status_code=404, detail="Document not found.")
    return doc


def _build_next_actions(doc: MedicalDocument) -> list[dict[str, str]]:
    actions: list[dict[str, str]] = []
    if doc.category == "lab_report":
        actions.append({"label": "Open in Report Reader", "route": "/reports"})
    elif doc.category == "hospital_bill":
        actions.append({"label": "Benchmark in Bill Check", "route": "/bill-check"})
    elif doc.category == "insurance_document":
        actions.append({"label": "Check SchemeMatch", "route": "/schemes"})
    actions.append({"label": "Coordinate in AI Assistant", "route": "/assistant"})
    actions.append({"label": "Add to Care Plan", "route": "/plans"})
    return actions


def serialize_document(doc: MedicalDocument, include_detail: bool = False) -> dict[str, Any]:
    token, exp = create_signed_file_token(doc.id, doc.user_id)
    ext = doc.extraction
    out: dict[str, Any] = {
        "id": doc.id,
        "title": doc.title,
        "original_filename": doc.original_filename,
        "mime_type": doc.mime_type,
        "file_size": doc.file_size,
        "page_count": doc.page_count,
        "category": doc.category,
        "category_label": DOCUMENT_CATEGORIES.get(doc.category, "Other medical document"),
        "category_confidence": doc.category_confidence,
        "category_confirmed": doc.category_confirmed,
        "processing_status": doc.processing_status,
        "processing_error": doc.processing_error,
        "document_date": doc.document_date,
        "provider_name": doc.provider_name,
        "patient_name_extracted": doc.patient_name_extracted,
        "family_member_id": doc.family_member_id,
        "patient_confirmed": doc.patient_confirmed,
        "source_channel": doc.source_channel,
        "signed_file_url": f"/api/documents/{doc.id}/file?token={token}",
        "signed_url_expires_at": exp,
        "summary": ext.summary if ext else "",
        "warnings": ext.warnings if ext else [],
        "overall_confidence": ext.overall_confidence if ext else 0.0,
        "created_at": doc.created_at.isoformat() if doc.created_at else None,
        "updated_at": doc.updated_at.isoformat() if doc.updated_at else None,
    }
    if include_detail:
        out["structured_data"] = ext.structured_data if ext else {}
        out["pages"] = [
            {"page": p.get("page"), "method": p.get("method"), "text": p.get("text", "")}
            for p in (ext.pages_json if ext else [])
        ]
        out["fields"] = [
            {
                "id": f.id,
                "field_key": f.field_key,
                "field_label": f.field_label,
                "original_text": f.original_text,
                "normalized_value": f.normalized_value,
                "unit": f.unit,
                "page_number": f.page_number,
                "source_span": f.source_span,
                "confidence": f.confidence,
                "extraction_method": f.extraction_method,
                "validation_status": f.validation_status,
            }
            for f in doc.fields
        ]
        out["next_actions"] = _build_next_actions(doc)
    return out


def _bg_process_document(doc_id: int) -> None:
    with SessionLocal() as db:
        doc = db.get(MedicalDocument, doc_id)
        if doc is not None:
            process_document_record(db, doc)


@router.get("/meta")
def document_meta(user: User = Depends(_require_premium)):
    return {
        "categories": [{"id": k, "label": v} for k, v in DOCUMENT_CATEGORIES.items()],
        "allowed_extensions": sorted(ALLOWED_EXTENSIONS),
        "max_bytes": MAX_DOCUMENT_BYTES,
    }


@router.get("")
def list_documents(
    category: str | None = None,
    family_member_id: int | None = None,
    q: str | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(_require_premium),
):
    query = db.query(MedicalDocument).filter(MedicalDocument.user_id == user.id)
    if category and category in DOCUMENT_CATEGORIES:
        query = query.filter(MedicalDocument.category == category)
    if family_member_id is not None:
        query = query.filter(MedicalDocument.family_member_id == family_member_id)
    docs = query.order_by(desc(MedicalDocument.created_at)).all()
    if q and q.strip():
        needle = q.strip().lower()
        docs = [
            d
            for d in docs
            if needle in d.title.lower()
            or needle in d.original_filename.lower()
            or needle in (d.provider_name or "").lower()
            or needle in ((d.extraction.summary if d.extraction else "") or "").lower()
        ]
    return {"documents": [serialize_document(d) for d in docs]}


@router.post("/upload", status_code=status.HTTP_201_CREATED, dependencies=[Depends(rate_limit("doc_upload", 20, 60))])
async def upload_document(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    title: str = Form(""),
    family_member_id: int | None = Form(None),
    source_channel: str = Form("library"),
    consent_granted: bool = Form(True),
    wait: bool = Query(True),
    db: Session = Depends(get_db),
    user: User = Depends(_require_premium),
):
    if not consent_granted:
        raise HTTPException(status_code=422, detail="Explicit document processing consent is required.")

    if family_member_id is not None:
        fm = db.get(FamilyMember, family_member_id)
        if fm is None or fm.user_id != user.id:
            raise HTTPException(status_code=404, detail="Family member not found.")

    raw = await file.read()
    try:
        safe_name, resolved_mime = validate_document_bytes(file.filename or "document", file.content_type, raw)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))

    checksum = compute_sha256(raw)
    existing = (
        db.query(MedicalDocument)
        .filter(MedicalDocument.user_id == user.id, MedicalDocument.sha256_hash == checksum)
        .first()
    )
    if existing is not None:
        _audit(db, user.id, existing.id, "upload_duplicate", f"channel={source_channel}")
        return {"duplicate": True, "document": serialize_document(existing, include_detail=True)}

    ext = Path(safe_name).suffix.lower()
    storage_key = store_encrypted_bytes(user.id, ext, raw)
    doc_title = title.strip() or Path(safe_name).stem.replace("_", " ").replace("-", " ").strip()[:160] or "Medical Document"

    doc = MedicalDocument(
        user_id=user.id,
        family_member_id=family_member_id,
        patient_confirmed=family_member_id is not None,
        title=doc_title,
        original_filename=safe_name,
        mime_type=resolved_mime,
        file_size=len(raw),
        sha256_hash=checksum,
        storage_key=storage_key,
        processing_status="QUEUED",
        source_channel="assistant" if source_channel == "assistant" else "library",
        consent_granted=True,
    )
    db.add(doc)
    db.commit()
    db.refresh(doc)
    _audit(db, user.id, doc.id, "upload", f"mime={resolved_mime};size={len(raw)};channel={doc.source_channel}")

    if wait:
        doc = process_document_record(db, doc)
    else:
        background_tasks.add_task(_bg_process_document, doc.id)

    return {"duplicate": False, "document": serialize_document(doc, include_detail=True)}


@router.get("/{doc_id}")
def get_document(doc_id: int, db: Session = Depends(get_db), user: User = Depends(_require_premium)):
    doc = _get_owned_doc(db, doc_id, user)
    _audit(db, user.id, doc.id, "view")
    return {"document": serialize_document(doc, include_detail=True)}


class DocumentPatchIn(BaseModel):
    title: str | None = Field(default=None, max_length=200)
    category: str | None = None
    confirm_category: bool = False
    family_member_id: int | None = None
    confirm_patient: bool = False


@router.patch("/{doc_id}")
def update_document(
    doc_id: int,
    payload: DocumentPatchIn,
    db: Session = Depends(get_db),
    user: User = Depends(_require_premium),
):
    doc = _get_owned_doc(db, doc_id, user)
    if payload.title is not None and payload.title.strip():
        doc.title = payload.title.strip()
    if payload.category is not None:
        if payload.category not in DOCUMENT_CATEGORIES:
            raise HTTPException(status_code=422, detail="Invalid document category.")
        doc.category = payload.category
        doc.category_confirmed = True
    elif payload.confirm_category:
        doc.category_confirmed = True

    if payload.family_member_id is not None:
        if payload.family_member_id == 0:
            doc.family_member_id = None
            doc.patient_confirmed = True
        else:
            fm = db.get(FamilyMember, payload.family_member_id)
            if fm is None or fm.user_id != user.id:
                raise HTTPException(status_code=404, detail="Family member not found.")
            doc.family_member_id = fm.id
            doc.patient_confirmed = True
    elif payload.confirm_patient:
        doc.patient_confirmed = True

    db.commit()
    if payload.category is not None:
        doc = process_document_record(db, doc)
    else:
        db.refresh(doc)
    _audit(db, user.id, doc.id, "classify_confirm", f"category={doc.category}")
    return {"document": serialize_document(doc, include_detail=True)}


@router.post("/{doc_id}/retry")
def retry_document(doc_id: int, db: Session = Depends(get_db), user: User = Depends(_require_premium)):
    doc = _get_owned_doc(db, doc_id, user)
    doc = process_document_record(db, doc)
    _audit(db, user.id, doc.id, "retry", f"status={doc.processing_status}")
    return {"document": serialize_document(doc, include_detail=True)}


class DocumentAskIn(BaseModel):
    question: str = Field(min_length=2, max_length=600)


@router.post("/{doc_id}/ask", dependencies=[Depends(rate_limit("doc_ask", 30, 60))])
def ask_document(
    doc_id: int,
    payload: DocumentAskIn,
    db: Session = Depends(get_db),
    user: User = Depends(_require_premium),
):
    doc = _get_owned_doc(db, doc_id, user)
    _audit(db, user.id, doc.id, "ask")
    return ask_document_question(doc, payload.question)


class CompareDocsIn(BaseModel):
    first_document_id: int
    second_document_id: int


@router.post("/compare")
def compare_two_documents(
    payload: CompareDocsIn,
    db: Session = Depends(get_db),
    user: User = Depends(_require_premium),
):
    doc_a = _get_owned_doc(db, payload.first_document_id, user)
    doc_b = _get_owned_doc(db, payload.second_document_id, user)
    _audit(db, user.id, doc_a.id, "compare", f"with={doc_b.id}")
    return compare_documents(doc_a, doc_b)


@router.get("/{doc_id}/file")
def get_document_file(
    doc_id: int,
    token: str | None = Query(None),
    db: Session = Depends(get_db),
    user: User | None = Depends(get_current_user),
):
    authorized_user_id: int | None = None
    if token:
        authorized_user_id = verify_signed_file_token(token, doc_id)
    if authorized_user_id is None and user is not None:
        if user.subscription_tier == "premium" or user.role in ("staff", "admin"):
            authorized_user_id = user.id
    if authorized_user_id is None:
        raise HTTPException(status_code=403, detail="Document access denied or temporary link expired.")

    doc = db.get(MedicalDocument, doc_id)
    if doc is None or doc.user_id != authorized_user_id:
        raise HTTPException(status_code=404, detail="Document not found.")

    try:
        raw = read_encrypted_bytes(doc.storage_key)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="Document file missing.")

    _audit(db, authorized_user_id, doc.id, "download")
    return Response(
        content=raw,
        media_type=doc.mime_type or "application/octet-stream",
        headers={
            "Content-Disposition": f'inline; filename="{doc.original_filename}"',
            "Cache-Control": "private, no-store",
        },
    )


@router.delete("/{doc_id}")
def delete_document(doc_id: int, db: Session = Depends(get_db), user: User = Depends(_require_premium)):
    doc = _get_owned_doc(db, doc_id, user)
    storage_key = doc.storage_key
    _audit(db, user.id, doc.id, "delete", f"title={doc.title[:60]}")
    db.delete(doc)
    db.commit()
    delete_encrypted_bytes(storage_key)
    return {"deleted": True}
