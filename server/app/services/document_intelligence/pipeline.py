"""OCR, classification, document-specific schema extraction, Q&A, and comparison."""
from __future__ import annotations

import io
import re
from datetime import datetime, timezone
from typing import Any

from PIL import Image
from pypdf import PdfReader
from sqlalchemy.orm import Session

import ai

from ...models import DocumentExtraction, DocumentField, FamilyMember, MedicalDocument
from .storage import read_encrypted_bytes

DOCUMENT_CATEGORIES: dict[str, str] = {
    "lab_report": "Laboratory report",
    "prescription": "Prescription",
    "hospital_bill": "Hospital bill",
    "discharge_summary": "Discharge summary",
    "consultation_note": "Doctor consultation note",
    "insurance_document": "Insurance document",
    "medical_certificate": "Medical certificate",
    "imaging_report": "Imaging report",
    "other": "Other medical document",
}

PROCESSING_STATES = (
    "UPLOADED",
    "VALIDATING",
    "QUEUED",
    "PROCESSING",
    "EXTRACTING",
    "VALIDATING_RESULTS",
    "COMPLETED",
    "NEEDS_VERIFICATION",
    "FAILED",
)

_NON_DIAGNOSTIC_NOTE = (
    "Informational summary grounded in your uploaded document only. "
    "TRACE does not provide a medical diagnosis; please confirm findings with your doctor."
)

_ocr_engine: Any = None


def _get_ocr():
    global _ocr_engine
    if _ocr_engine is None:
        from rapidocr_onnxruntime import RapidOCR

        _ocr_engine = RapidOCR()
    return _ocr_engine


def _run_ocr_on_image_bytes(raw: bytes) -> str:
    import numpy as np

    img = np.array(Image.open(io.BytesIO(raw)).convert("RGB"))
    ocr = _get_ocr()
    result, _ = ocr(img)
    if not result:
        return ""
    lines = [str(item[1]).strip() for item in result if len(item) >= 2 and str(item[1]).strip()]
    return "\n".join(lines)


def extract_pages(mime_type: str, raw: bytes) -> list[dict[str, Any]]:
    """Extract text per page from native PDFs or OCR from images/scanned PDFs."""
    if mime_type == "application/pdf":
        reader = PdfReader(io.BytesIO(raw))
        pages: list[dict[str, Any]] = []
        for idx, page in enumerate(reader.pages, start=1):
            text = (page.extract_text() or "").strip()
            method = "pdf_text"
            if len(text) < 20:
                ocr_chunks: list[str] = []
                try:
                    for img_file in getattr(page, "images", []):
                        chunk = _run_ocr_on_image_bytes(img_file.data)
                        if chunk:
                            ocr_chunks.append(chunk)
                except Exception:
                    pass
                if ocr_chunks:
                    text = "\n".join(ocr_chunks).strip()
                    method = "ocr"
            pages.append({"page": idx, "text": text, "method": method})
        return pages or [{"page": 1, "text": "", "method": "pdf_text"}]

    # JPG / JPEG / PNG
    text = _run_ocr_on_image_bytes(raw)
    return [{"page": 1, "text": text, "method": "ocr"}]


_CATEGORY_KEYWORDS: dict[str, tuple[str, ...]] = {
    "lab_report": (
        "hemoglobin", "hb", "wbc", "platelet", "creatinine", "hba1c", "glucose",
        "cholesterol", "tsh", "bilirubin", "reference range", "pathology", "laboratory",
        "cbc", "lipid profile", "lft", "kft", "mg/dl", "g/dl", "u/l",
    ),
    "hospital_bill": (
        "invoice", "bill no", "tax invoice", "room rent", "icu charges", "ot charges",
        "surgeon fee", "net payable", "grand total", "total amount", "gst", "cgst", "sgst",
        "billing summary", "hospital bill", "rs.", "inr", "₹",
    ),
    "prescription": (
        "rx", "prescription", "tablet", "tab.", "cap.", "syrup", "od", "bd", "tds",
        "twice daily", "once daily", "before food", "after food", "mg", "dosage",
    ),
    "discharge_summary": (
        "discharge summary", "date of admission", "date of discharge", "course in hospital",
        "discharge advice", "discharge medication", "condition at discharge", "follow up",
    ),
    "imaging_report": (
        "mri", "ct scan", "x-ray", "ultrasound", "sonography", "usg", "radiology",
        "impression:", "findings:", "doppler", "ecg", "echocardiogram",
    ),
    "insurance_document": (
        "policy number", "sum insured", "tpa", "cashless", "pre-authorization",
        "claim id", "health insurance", "insurer", "coverage", "ayushman",
    ),
    "medical_certificate": (
        "medical certificate", "unfit for duty", "fit to resume", "bed rest",
        "hereby certify", "sick leave",
    ),
    "consultation_note": (
        "chief complaint", "history of present illness", "on examination", "vital signs",
        "opd", "consultation", "provisional assessment", "plan:",
    ),
}


def classify_document(text: str, filename: str = "") -> tuple[str, float, list[str]]:
    """Return (category, confidence, warnings)."""
    hay = f"{filename}\n{text}".lower()
    scores: dict[str, int] = {}
    for cat, kws in _CATEGORY_KEYWORDS.items():
        hits = sum(1 for kw in kws if kw in hay)
        if hits:
            scores[cat] = hits

    if not scores:
        return "other", 0.25, ["Document category could not be determined automatically. Please confirm."]

    ranked = sorted(scores.items(), key=lambda kv: kv[1], reverse=True)
    top_cat, top_hits = ranked[0]
    second_hits = ranked[1][1] if len(ranked) > 1 else 0
    confidence = min(0.96, 0.45 + top_hits * 0.12 - (0.15 if second_hits >= top_hits - 1 and second_hits > 0 else 0.0))
    warnings: list[str] = []
    if confidence < 0.60 or (second_hits > 0 and top_hits - second_hits <= 1):
        warnings.append(
            f"Classified as '{DOCUMENT_CATEGORIES.get(top_cat, top_cat)}' with moderate confidence ({int(confidence * 100)}%). Please confirm."
        )
    return top_cat, round(confidence, 2), warnings


def _find_line_match(pages: list[dict[str, Any]], patterns: tuple[str, ...]) -> tuple[str, int, str, str] | None:
    """Return (original_text, page_num, source_span, method) for the first matching regex."""
    for p in pages:
        lines = (p.get("text") or "").splitlines()
        for idx, line in enumerate(lines, start=1):
            clean = line.strip()
            if not clean:
                continue
            for pat in patterns:
                m = re.search(pat, clean, flags=re.IGNORECASE)
                if m:
                    val = m.group(1).strip() if m.lastindex else clean
                    return val, p["page"], f"line {idx}", p.get("method", "pdf_text")
    return None


def _normalize_date(raw_date: str) -> str:
    for fmt in ("%d-%m-%Y", "%d/%m/%Y", "%Y-%m-%d", "%d %b %Y", "%d %B %Y", "%d-%b-%Y"):
        try:
            return datetime.strptime(raw_date.strip(), fmt).strftime("%Y-%m-%d")
        except ValueError:
            continue
    return ""


def _add_field(
    fields: list[dict[str, Any]],
    *,
    key: str,
    label: str,
    original_text: str,
    normalized_value: str = "",
    unit: str = "",
    page_number: int = 1,
    source_span: str = "",
    confidence: float = 0.85,
    extraction_method: str = "explicit",
    validation_status: str = "verified",
) -> None:
    fields.append(
        {
            "field_key": key,
            "field_label": label,
            "original_text": original_text[:390],
            "normalized_value": normalized_value[:240],
            "unit": unit[:38],
            "page_number": page_number,
            "source_span": source_span[:190],
            "confidence": round(confidence, 2),
            "extraction_method": extraction_method,
            "validation_status": validation_status,
        }
    )


def extract_schema_for_category(
    category: str,
    pages: list[dict[str, Any]],
) -> tuple[dict[str, Any], list[dict[str, Any]], str, list[str], float]:
    """Run document-specific schema extraction with full source traceability."""
    full_text = "\n".join(p.get("text") or "" for p in pages).strip()
    fields: list[dict[str, Any]] = []
    warnings: list[str] = []
    structured: dict[str, Any] = {"schema_type": category}

    if len(full_text) < 15:
        warnings.append("Very little readable text was detected. Try uploading a clearer scan or native PDF.")
        return structured, fields, "No readable text could be extracted from this document.", warnings, 0.15

    # Common header metadata (never invented if absent)
    pat_hit = _find_line_match(pages, (r"(?:patient\s*name|name\s*of\s*patient|patient)\s*[:\-]\s*([A-Za-z .]{2,60})",))
    if pat_hit:
        val, pg, span, meth = pat_hit
        structured["patient_name"] = val
        _add_field(
            fields,
            key="patient_name",
            label="Patient name",
            original_text=val,
            normalized_value=val.title(),
            page_number=pg,
            source_span=span,
            confidence=0.88 if meth == "pdf_text" else 0.76,
            extraction_method=meth if meth == "ocr" else "explicit",
            validation_status="verified" if meth == "pdf_text" else "needs_review",
        )

    date_hit = _find_line_match(
        pages,
        (
            r"(?:date|bill\s*date|report\s*date|sample\s*date|date\s*of\s*discharge)\s*[:\-]\s*([0-9]{1,2}[/-][0-9]{1,2}[/-][0-9]{2,4}|[0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{1,2}\s+[A-Za-z]{3,9}\s+[0-9]{4})",
            r"\b([0-9]{1,2}[/-][0-9]{1,2}[/-][0-9]{4}|[0-9]{4}-[0-9]{2}-[0-9]{2})\b",
        ),
    )
    if date_hit:
        val, pg, span, meth = date_hit
        norm_d = _normalize_date(val)
        structured["document_date"] = val
        _add_field(
            fields,
            key="document_date",
            label="Document date",
            original_text=val,
            normalized_value=norm_d,
            page_number=pg,
            source_span=span,
            confidence=0.86 if norm_d else 0.65,
            extraction_method=meth if meth == "ocr" else "explicit",
            validation_status="verified" if norm_d else "needs_review",
        )

    prov_hit = _find_line_match(
        pages,
        (
            r"(?:hospital|laboratory|lab\s*name|clinic|diagnostic\s*centre|medical\s*center)\s*[:\-]\s*([^\n]{3,90})",
            r"^([A-Z][A-Za-z0-9 &.,-]{3,70}(?:Hospital|Diagnostics|Laboratory|Lab|Clinic|Medical Centre))$",
        ),
    )
    if prov_hit:
        val, pg, span, meth = prov_hit
        structured["provider_name"] = val
        _add_field(
            fields,
            key="provider_name",
            label="Hospital / Lab",
            original_text=val,
            page_number=pg,
            source_span=span,
            confidence=0.82,
            extraction_method=meth if meth == "ocr" else "explicit",
        )

    doc_hit = _find_line_match(pages, (r"(?:dr\.?|doctor|consultant|referred\s*by)\s*[:.\-]?\s*(Dr\.?\s*[A-Za-z .]{2,60}|[A-Za-z .]{3,60})",))
    if doc_hit:
        val, pg, span, meth = doc_hit
        structured["doctor_name"] = val
        _add_field(
            fields,
            key="doctor_name",
            label="Doctor",
            original_text=val,
            page_number=pg,
            source_span=span,
            confidence=0.78,
            extraction_method=meth if meth == "ocr" else "explicit",
        )

    # Category-specific extraction schemas
    summary = ""
    if category == "lab_report":
        try:
            rep = ai.summarize_report(full_text[:12000])
            items = rep.get("values") or []
            structured["tests"] = items
            structured["abnormal_count"] = rep.get("abnormal_count", 0)
            structured["total_tests"] = rep.get("total_count", len(items))
            for item in items[:25]:
                name = item.get("name") or "Test"
                val = str(item.get("value_text") or item.get("value") or "")
                unit = str(item.get("unit") or "")
                ref = str(item.get("reference_text") or "")
                flag = item.get("status") or "normal"
                pg_num = 1
                span_ref = ""
                for p in pages:
                    for idx, line in enumerate((p.get("text") or "").splitlines(), start=1):
                        if name.lower()[:4] in line.lower():
                            pg_num = p["page"]
                            span_ref = f"line {idx}"
                            break
                    if span_ref:
                        break
                _add_field(
                    fields,
                    key=f"lab_{item.get('id') or re.sub(r'[^a-z0-9]+', '_', name.lower()).strip('_')}",
                    label=name,
                    original_text=f"{name}: {val} {unit}".strip() + (f" (Ref: {ref})" if ref else ""),
                    normalized_value=val,
                    unit=unit,
                    page_number=pg_num,
                    source_span=span_ref,
                    confidence=0.90 if span_ref else 0.78,
                    extraction_method="explicit" if pages[pg_num - 1].get("method") == "pdf_text" else "ocr",
                    validation_status="needs_review" if flag != "normal" else "verified",
                )
            summary = f"{rep.get('summary', '')} ({_NON_DIAGNOSTIC_NOTE})".strip()
        except Exception:
            warnings.append("Standard lab analytes could not be parsed cleanly; please review raw extracted lines.")
            summary = f"Laboratory document extracted ({len(full_text.splitlines())} lines). {_NON_DIAGNOSTIC_NOTE}"

    elif category == "hospital_bill":
        line_items: list[dict[str, Any]] = []
        total_amount: float | None = None
        tax_amount: float | None = None
        for p in pages:
            for idx, raw_line in enumerate((p.get("text") or "").splitlines(), start=1):
                line = raw_line.strip()
                if not line:
                    continue
                m_total = re.search(r"(?:grand\s*total|net\s*payable|total\s*amount|amount\s*payable)\s*[:\-]?\s*(?:rs\.?|inr|₹)?\s*([\d,]+(?:\.\d{1,2})?)", line, re.I)
                if m_total:
                    total_amount = float(m_total.group(1).replace(",", ""))
                    _add_field(
                        fields,
                        key="bill_total",
                        label="Total Bill Amount",
                        original_text=line,
                        normalized_value=str(total_amount),
                        unit="INR",
                        page_number=p["page"],
                        source_span=f"line {idx}",
                        confidence=0.92,
                    )
                    continue
                m_tax = re.search(r"(?:gst|cgst|sgst|tax)\s*[:\-]?\s*(?:rs\.?|inr|₹)?\s*([\d,]+(?:\.\d{1,2})?)", line, re.I)
                if m_tax:
                    tax_amount = float(m_tax.group(1).replace(",", ""))
                    _add_field(
                        fields,
                        key="bill_tax",
                        label="Tax / GST",
                        original_text=line,
                        normalized_value=str(tax_amount),
                        unit="INR",
                        page_number=p["page"],
                        source_span=f"line {idx}",
                        confidence=0.84,
                    )
                    continue
                m_item = re.match(r"^([A-Za-z][A-Za-z0-9 &()/-]{2,60}?)\s+(?:(\d+)\s*[xX×]\s*)?(?:rs\.?|inr|₹)?\s*([\d,]+(?:\.\d{1,2})?)$", line)
                if m_item:
                    desc = m_item.group(1).strip()
                    qty = int(m_item.group(2)) if m_item.group(2) else 1
                    amt = float(m_item.group(3).replace(",", ""))
                    if amt >= 50:
                        line_items.append({"description": desc, "quantity": qty, "amount": amt, "page": p["page"]})
                        _add_field(
                            fields,
                            key=f"line_item_{len(line_items)}",
                            label=desc,
                            original_text=line,
                            normalized_value=str(amt),
                            unit="INR",
                            page_number=p["page"],
                            source_span=f"line {idx}",
                            confidence=0.82,
                        )
        structured["line_items"] = line_items
        structured["total_amount"] = total_amount
        structured["tax_amount"] = tax_amount
        if total_amount is None:
            warnings.append("Total bill amount was not clearly detected; please verify line items.")
        summary = (
            f"Hospital bill with {len(line_items)} extracted line item(s)"
            + (f" and stated total INR {int(total_amount):,}." if total_amount else ".")
        )

    elif category == "prescription":
        meds: list[dict[str, Any]] = []
        for p in pages:
            for idx, raw_line in enumerate((p.get("text") or "").splitlines(), start=1):
                line = raw_line.strip()
                if re.search(r"^(?:tab\.?|cap\.?|syr\.?|inj\.?|rx\b)|\b(?:od|bd|tds|hs|sos|once daily|twice daily|\d+\s*mg)\b", line, re.I):
                    meds.append({"medication_text": line, "page": p["page"]})
                    _add_field(
                        fields,
                        key=f"medication_{len(meds)}",
                        label=f"Medication {len(meds)}",
                        original_text=line,
                        page_number=p["page"],
                        source_span=f"line {idx}",
                        confidence=0.84,
                        validation_status="needs_review",
                    )
        structured["medications"] = meds
        if not meds:
            warnings.append("No structured medication lines matched standard dosage patterns.")
        summary = f"Prescription containing {len(meds)} extracted medication instruction(s). Follow only your prescribing doctor's directions."

    elif category == "discharge_summary":
        instr: list[str] = []
        followup: list[str] = []
        for p in pages:
            for idx, raw_line in enumerate((p.get("text") or "").splitlines(), start=1):
                line = raw_line.strip()
                if re.search(r"follow[\s-]?up|review\s+after|revisit", line, re.I):
                    followup.append(line)
                    _add_field(fields, key=f"followup_{len(followup)}", label="Follow-up instruction", original_text=line, page_number=p["page"], source_span=f"line {idx}", confidence=0.85)
                elif re.search(r"advice|instruction|diet|avoid|wound|rest|activity", line, re.I):
                    instr.append(line)
                    _add_field(fields, key=f"instruction_{len(instr)}", label="Discharge instruction", original_text=line, page_number=p["page"], source_span=f"line {idx}", confidence=0.82)
        structured["discharge_instructions"] = instr
        structured["follow_up_instructions"] = followup
        summary = f"Discharge summary with {len(instr)} care instruction(s) and {len(followup)} follow-up note(s). {_NON_DIAGNOSTIC_NOTE}"

    else:
        # imaging_report, consultation_note, insurance_document, medical_certificate, other
        key_lines = [ln.strip() for p in pages for ln in (p.get("text") or "").splitlines() if len(ln.strip()) > 12][:8]
        structured["highlights"] = key_lines
        for idx, line in enumerate(key_lines[:6], start=1):
            _add_field(
                fields,
                key=f"highlight_{idx}",
                label=f"Extracted note {idx}",
                original_text=line,
                page_number=1,
                source_span=f"snippet {idx}",
                confidence=0.72,
                validation_status="needs_review",
            )
        summary = f"{DOCUMENT_CATEGORIES.get(category, 'Medical document')} processed across {len(pages)} page(s). {_NON_DIAGNOSTIC_NOTE}"

    confs = [f["confidence"] for f in fields]
    overall_conf = round(sum(confs) / len(confs), 2) if confs else 0.45
    return structured, fields, summary, warnings, overall_conf


def process_document_record(db: Session, doc: MedicalDocument) -> MedicalDocument:
    """Run full state-machine extraction pipeline on a stored encrypted MedicalDocument."""
    try:
        doc.processing_status = "VALIDATING"
        doc.processing_error = ""
        db.commit()

        raw = read_encrypted_bytes(doc.storage_key)

        doc.processing_status = "PROCESSING"
        db.commit()
        pages = extract_pages(doc.mime_type, raw)
        doc.page_count = len(pages)

        doc.processing_status = "EXTRACTING"
        db.commit()
        full_text = "\n".join(p.get("text") or "" for p in pages)
        if not doc.category_confirmed:
            cat, cat_conf, cat_warns = classify_document(full_text, doc.original_filename)
            doc.category = cat
            doc.category_confidence = cat_conf
        else:
            cat_warns = []

        structured, field_dicts, summary, schema_warns, overall_conf = extract_schema_for_category(doc.category, pages)
        all_warnings = [*cat_warns, *schema_warns]

        # Update top-level metadata from extracted fields without overwriting confirmed patient link
        doc.document_date = structured.get("document_date", doc.document_date or "")
        doc.provider_name = structured.get("provider_name", doc.provider_name or "")
        doc.patient_name_extracted = structured.get("patient_name", doc.patient_name_extracted or "")

        # Ambiguous family member check
        if doc.family_member_id is None and doc.patient_name_extracted and not doc.patient_confirmed:
            members = db.query(FamilyMember).filter(FamilyMember.user_id == doc.user_id).all()
            if members:
                all_warnings.append(
                    f"Extracted patient name '{doc.patient_name_extracted}'. Please confirm whether this belongs to you or a family member."
                )

        doc.processing_status = "VALIDATING_RESULTS"
        db.commit()

        # Upsert DocumentExtraction and replace DocumentField rows idempotently
        ext = db.query(DocumentExtraction).filter(DocumentExtraction.document_id == doc.id).first()
        if ext is None:
            ext = DocumentExtraction(document_id=doc.id)
            db.add(ext)
        ext.schema_type = doc.category
        ext.raw_ocr_text = full_text
        ext.pages_json = pages
        ext.summary = summary
        ext.warnings = all_warnings
        ext.structured_data = structured
        ext.overall_confidence = overall_conf

        db.query(DocumentField).filter(DocumentField.document_id == doc.id).delete()
        for fd in field_dicts:
            db.add(DocumentField(document_id=doc.id, **fd))

        doc.processing_status = "NEEDS_VERIFICATION" if (all_warnings or not doc.category_confirmed and doc.category_confidence < 0.60) else "COMPLETED"
        doc.updated_at = datetime.now(timezone.utc).replace(tzinfo=None)
        db.commit()
        db.refresh(doc)
        return doc
    except Exception as exc:
        doc.processing_status = "FAILED"
        doc.processing_error = str(exc)[:380]
        db.commit()
        db.refresh(doc)
        return doc


def ask_document_question(doc: MedicalDocument, question: str) -> dict[str, Any]:
    """Answer a question strictly grounded in extracted document pages and fields."""
    ext = doc.extraction
    if ext is None or not (ext.raw_ocr_text or "").strip():
        return {
            "answer": "This document does not have readable extracted text yet. Try running Retry Processing or uploading a clearer file.",
            "citations": [],
            "disclaimer": _NON_DIAGNOSTIC_NOTE,
        }

    q_lower = question.lower().strip()
    pages = ext.pages_json or []
    citations: list[dict[str, Any]] = []

    # High-level summary requests
    if any(k in q_lower for k in ("explain", "summarize", "summary", "important", "finding", "overview", "charges")):
        answer_parts = [ext.summary or ""]
        abnormal_fields = [f for f in doc.fields if f.validation_status == "needs_review" or f.field_key.startswith(("bill_total", "medication_", "followup_"))]
        for f in abnormal_fields[:5]:
            answer_parts.append(f"• {f.field_label}: {f.original_text} (Page {f.page_number})")
            citations.append({"document_id": doc.id, "title": doc.title, "page": f.page_number, "snippet": f.original_text})
        if "question" in q_lower or "doctor" in q_lower:
            answer_parts.append(
                "Questions to ask your doctor: 1) Which findings need follow-up? 2) Do any medicines or tests need adjustment? 3) What is the expected next step?"
            )
        return {
            "answer": "\n".join(p for p in answer_parts if p),
            "citations": citations[:5],
            "disclaimer": _NON_DIAGNOSTIC_NOTE,
        }

    # Keyword-grounded search across fields and pages
    tokens = [w for w in re.findall(r"[a-z0-9]{3,}", q_lower) if w not in ("what", "this", "that", "with", "from", "have", "does", "about", "document", "report", "please")]
    matched_lines: list[tuple[int, str]] = []
    for f in doc.fields:
        hay = f"{f.field_label} {f.original_text}".lower()
        if any(t in hay for t in tokens):
            matched_lines.append((f.page_number, f"{f.field_label}: {f.original_text}"))

    if not matched_lines:
        for p in pages:
            for line in (p.get("text") or "").splitlines():
                clean = line.strip()
                if clean and any(t in clean.lower() for t in tokens):
                    matched_lines.append((p["page"], clean))

    if not matched_lines:
        return {
            "answer": f"I could not find information matching '{question}' inside '{doc.title}'. Please verify whether that detail appears on another page or document.",
            "citations": [],
            "disclaimer": _NON_DIAGNOSTIC_NOTE,
        }

    seen: set[str] = set()
    bullets: list[str] = []
    for pg, txt in matched_lines:
        if txt in seen:
            continue
        seen.add(txt)
        bullets.append(f"• {txt} ({doc.title}, Page {pg})")
        citations.append({"document_id": doc.id, "title": doc.title, "page": pg, "snippet": txt})
        if len(bullets) >= 6:
            break

    return {
        "answer": f"Based on '{doc.title}':\n" + "\n".join(bullets),
        "citations": citations,
        "disclaimer": _NON_DIAGNOSTIC_NOTE,
    }


def compare_documents(doc_a: MedicalDocument, doc_b: MedicalDocument) -> dict[str, Any]:
    """Compare numeric/extracted fields across two authorized documents."""
    map_a = {f.field_key: f for f in doc_a.fields}
    map_b = {f.field_key: f for f in doc_b.fields}
    shared_keys = [k for k in map_a if k in map_b and k not in ("patient_name", "document_date", "provider_name", "doctor_name")]

    comparisons: list[dict[str, Any]] = []
    for k in shared_keys:
        fa, fb = map_a[k], map_b[k]
        delta = None
        try:
            va = float(fa.normalized_value)
            vb = float(fb.normalized_value)
            delta = round(vb - va, 2)
        except (TypeError, ValueError):
            pass
        comparisons.append(
            {
                "field_label": fa.field_label,
                "first_value": fa.original_text,
                "first_page": fa.page_number,
                "second_value": fb.original_text,
                "second_page": fb.page_number,
                "delta": delta,
                "unit": fa.unit or fb.unit,
            }
        )

    return {
        "first_document": {"id": doc_a.id, "title": doc_a.title, "document_date": doc_a.document_date},
        "second_document": {"id": doc_b.id, "title": doc_b.title, "document_date": doc_b.document_date},
        "comparisons": comparisons,
        "summary": (
            f"Compared {len(comparisons)} shared item(s) between '{doc_a.title}' and '{doc_b.title}'."
            if comparisons
            else f"No identical numeric or structured fields were shared between '{doc_a.title}' and '{doc_b.title}'."
        ),
        "disclaimer": _NON_DIAGNOSTIC_NOTE,
    }
