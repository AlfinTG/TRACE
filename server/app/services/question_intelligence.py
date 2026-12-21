"""TRACE Universal Healthcare Question Intelligence & Semantic Retrieval Service."""
from __future__ import annotations

import csv
import io
import json
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
from pypdf import PdfReader
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import (
    QuestionImportLog,
    QuestionLibraryEntry,
    QuestionLibraryVersion,
    QuestionQueryTelemetry,
)

SEED_PATH = Path(__file__).resolve().parent.parent / "data" / "question_library_seed.json"

# Normalize Hindi (Devanagari), Hinglish, and common spelling variants into semantic anchor tokens
_HINGLISH_SYNONYMS: tuple[tuple[str, str], ...] = (
    ("योजना", "scheme yojana"),
    ("सरकारी", "government sarkari"),
    ("आयुष्मान", "ayushman pmjay"),
    ("इलाज", "treatment ilaaj"),
    ("खर्च", "cost price"),
    ("अस्पताल", "hospital"),
    ("डॉक्टर", "doctor specialist"),
    ("रिपोर्ट", "report lab"),
    ("जांच", "test check"),
    ("बिल", "bill charges"),
    ("बीमा", "insurance claim"),
    ("दवा", "medicine prescription"),
    ("बुखार", "fever"),
    ("दर्द", "pain"),
    ("सिरदर्द", "headache"),
    ("चक्कर", "dizziness"),
    ("sarkari", "government"),
    ("yojana", "scheme"),
    ("ilaaj", "treatment"),
    ("ilaj", "treatment"),
    ("kharcha", "cost price"),
    ("kharch", "cost price"),
    ("kitna", "how much cost"),
    ("kitne", "how much cost"),
    ("rate", "cost price"),
    ("daam", "cost price"),
    ("aspatal", "hospital"),
    ("dhoondo", "find search"),
    ("dhoondhu", "find search"),
    ("kahan", "where find"),
    ("batao", "tell suggest"),
    ("samjhao", "explain understand"),
    ("samjha", "explain understand"),
    ("jaanch", "test lab"),
    ("dawa", "medicine prescription"),
    ("dawai", "medicine prescription"),
    ("bima", "insurance"),
    ("madad", "assistance help"),
    ("sahayata", "assistance help"),
    ("ghutnon", "knee joint"),
    ("ghutna", "knee joint"),
    ("dil", "heart cardiology"),
    ("hriday", "heart cardiology"),
    ("dikhayein", "consult doctor"),
    ("dikha", "consult doctor"),
    ("bachche", "child pediatric"),
    ("bacche", "child pediatric"),
    ("papa", "father family"),
    ("mummy", "mother family"),
    ("sasta", "affordable budget"),
    ("sasti", "affordable budget"),
    ("achha", "good best"),
    ("achhe", "good best"),
    ("behosh", "fainted emergency"),
    ("saans", "breathing emergency"),
    ("bulayein", "call ambulance"),
    ("khoon", "blood donor bank"),
    ("rakht", "blood donor bank"),
    ("rakt", "blood donor bank"),
    ("nakaratmak", "negative"),
    ("sakaratmak", "positive"),
    ("प्लेटलेट", "platelets blood"),
    ("रक्त", "blood"),
    ("खून", "blood"),
    ("रक्तदाता", "blood donor"),
    ("raktkosh", "blood bank"),
    ("ayushmaan", "ayushman"),
    ("hospitl", "hospital"),
    ("cardilogist", "cardiologist"),
    ("orthopaedic", "orthopedic"),
    ("gynaecologist", "gynecologist"),
    ("paediatrician", "pediatrician"),
    ("haemoglobin", "hemoglobin"),
)

_HONEST_GAP_NOTES: dict[str, str] = {
    "insurance": "Note: TRACE does not yet have a live insurer network or TPA claim-status API. I can explain policy/claim concepts and analyze any policy or settlement letter you upload in Document Intelligence.",
    "diagnostics": "Note: TRACE provides indicative scan and test cost ranges plus indexed hospitals, but does not yet have live standalone diagnostic-lab booking or home-collection scheduling.",
    "prescription": "Note: TRACE can extract and explain uploaded prescriptions in plain language, but cannot prescribe medicines or verify live pharmacy stock and drug interactions.",
}

_INDEX_CACHE: dict[str, Any] = {
    "signature": None,
    "entries": [],
    "word_vec": None,
    "word_mat": None,
    "char_vec": None,
    "char_mat": None,
}


def _normalize_query(text: str) -> str:
    low = re.sub(r"[^\w\s\u0900-\u097f]", " ", (text or "").lower()).strip()
    tokens = [low]
    for src, target in _HINGLISH_SYNONYMS:
        if src in low:
            tokens.append(target)
    return " ".join(tokens)


def _sanitize_telemetry_query(text: str) -> str:
    cleaned = re.sub(r"\b\d{6,}\b", "[NUMBER]", (text or "").strip())
    cleaned = re.sub(r"\S+@\S+", "[EMAIL]", cleaned)
    return cleaned[:220]


def seed_question_library(db: Session) -> int:
    """Seed missing question library entries from JSON (preserving existing entries)."""
    if not SEED_PATH.exists():
        return 0
    existing_ids = set(db.scalars(select(QuestionLibraryEntry.question_id)).all())
    raw = json.loads(SEED_PATH.read_text(encoding="utf-8"))
    added_snapshot = []
    for item in raw:
        if item["question_id"] in existing_ids:
            continue
        entry = QuestionLibraryEntry(
            question_id=item["question_id"],
            category=item["category"],
            intent=item["intent"],
            sub_intent=item.get("sub_intent", ""),
            question_text=item["question_text"],
            language=item.get("language", "en"),
            variations=item.get("variations", []),
            entities=item.get("entities", []),
            required_info=item.get("required_info", []),
            optional_info=item.get("optional_info", []),
            follow_up_strategy=item.get("follow_up_strategy", ""),
            expected_outcome=item.get("expected_outcome", ""),
            capability=item.get("capability", ""),
            safety_note=item.get("safety_note", ""),
            enabled=True,
            version_number=1,
        )
        db.add(entry)
        added_snapshot.append(item)
    if not added_snapshot:
        return 0
    if not existing_ids:
        db.add(
            QuestionLibraryVersion(
                version_number=1,
                note=f"Initial TRACE Healthcare Question Library seed ({len(added_snapshot)} questions)",
                snapshot=added_snapshot,
                entry_count=len(added_snapshot),
            )
        )
    db.commit()
    return len(added_snapshot)


def _ensure_index(db: Session) -> dict[str, Any]:
    count = db.scalar(select(func.count(QuestionLibraryEntry.id)).where(QuestionLibraryEntry.enabled == True)) or 0  # noqa: E712
    latest_upd = db.scalar(select(func.max(QuestionLibraryEntry.updated_at)))
    sig = (count, str(latest_upd))
    if _INDEX_CACHE["signature"] == sig and _INDEX_CACHE["word_mat"] is not None:
        return _INDEX_CACHE

    rows = (
        db.query(QuestionLibraryEntry)
        .filter(QuestionLibraryEntry.enabled == True)  # noqa: E712
        .order_by(QuestionLibraryEntry.id.asc())
        .all()
    )
    if not rows:
        _INDEX_CACHE.update({"signature": sig, "entries": [], "word_mat": None, "char_mat": None})
        return _INDEX_CACHE

    docs = []
    for r in rows:
        joined_vars = " ".join(r.variations or [])
        joined_ents = " ".join(r.entities or [])
        raw_doc = f"{r.question_text} {joined_vars} {r.category} {r.intent} {joined_ents}"
        docs.append(_normalize_query(raw_doc))

    word_vec = TfidfVectorizer(ngram_range=(1, 2), min_df=1)
    char_vec = TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), min_df=1)
    word_mat = word_vec.fit_transform(docs)
    char_mat = char_vec.fit_transform(docs)

    _INDEX_CACHE.update({
        "signature": sig,
        "entries": rows,
        "word_vec": word_vec,
        "word_mat": word_mat,
        "char_vec": char_vec,
        "char_mat": char_mat,
    })
    return _INDEX_CACHE


def retrieve_top_matches(query: str, db: Session, top_k: int = 3) -> list[dict[str, Any]]:
    """Retrieve only the top-k semantically relevant question entries."""
    idx = _ensure_index(db)
    entries: list[QuestionLibraryEntry] = idx["entries"]
    if not entries or idx["word_mat"] is None:
        return []

    norm = _normalize_query(query)
    if not norm:
        return []

    q_word = idx["word_vec"].transform([norm])
    q_char = idx["char_vec"].transform([norm])
    word_sims = cosine_similarity(q_word, idx["word_mat"])[0]
    char_sims = cosine_similarity(q_char, idx["char_mat"])[0]
    combined = 0.65 * word_sims + 0.35 * char_sims

    top_indices = np.argsort(combined)[::-1][:top_k]
    results = []
    for i in top_indices:
        score = float(combined[i])
        r = entries[int(i)]
        results.append({
            "question_id": r.question_id,
            "category": r.category,
            "intent": r.intent,
            "sub_intent": r.sub_intent,
            "question_text": r.question_text,
            "language": r.language,
            "capability": r.capability,
            "required_info": r.required_info or [],
            "optional_info": r.optional_info or [],
            "follow_up_strategy": r.follow_up_strategy,
            "expected_outcome": r.expected_outcome,
            "safety_note": r.safety_note,
            "score": round(score, 4),
        })
    return results


def _extract_entities_from_query(query: str) -> dict[str, Any]:
    low = query.lower()
    city = "Bhopal" if "bhopal" in low else ("Indore" if "indore" in low else None)
    state = "Madhya Pradesh" if any(k in low for k in ("madhya pradesh", "indore", "bhopal", " mp ")) else None
    amt_match = re.search(r"\b(\d{3,7})\b", query.replace(",", ""))
    amount = float(amt_match.group(1)) if amt_match else None
    lang = "hi" if re.search(r"[\u0900-\u097f]", query) else ("hinglish" if any(k in low for k in ("mein", "kahan", "kitna", "batao", "samjha", "karun")) else "en")
    return {"city": city, "state": state, "amount": amount, "language": lang}


def interpret_query(
    query: str,
    db: Session,
    surface: str = "guided_assistant",
    log_telemetry: bool = True,
) -> dict[str, Any]:
    """Interpret a user query via semantic Question Library retrieval and log aggregated telemetry."""
    matches = retrieve_top_matches(query, db, top_k=3)
    top = matches[0] if matches else None
    score = top["score"] if top else 0.0
    recognized = bool(top and score >= 0.16)
    intent = top["intent"] if recognized and top else "navigation"
    entities = _extract_entities_from_query(query)

    if log_telemetry and query.strip():
        norm_q = _sanitize_telemetry_query(query)
        existing = (
            db.query(QuestionQueryTelemetry)
            .filter(
                QuestionQueryTelemetry.surface == surface,
                QuestionQueryTelemetry.normalized_query == norm_q,
            )
            .first()
        )
        if existing:
            existing.count += 1
            existing.similarity_score = round(score, 4)
            existing.matched_question_id = top["question_id"] if top else None
            existing.matched_intent = intent
            existing.was_recognized = recognized
            existing.last_seen_at = datetime.now(timezone.utc).replace(tzinfo=None)
        else:
            db.add(
                QuestionQueryTelemetry(
                    surface=surface,
                    normalized_query=norm_q,
                    matched_question_id=top["question_id"] if top else None,
                    matched_intent=intent,
                    similarity_score=round(score, 4),
                    was_recognized=recognized,
                    was_resolved=True,
                )
            )
        db.commit()

    return {
        "recognized": recognized,
        "confidence": round(score, 4),
        "intent": intent,
        "sub_intent": top["sub_intent"] if top else "",
        "category": top["category"] if top else "General healthcare navigation",
        "capability": top["capability"] if top else "guided_navigation",
        "follow_up_strategy": top["follow_up_strategy"] if top else "",
        "expected_outcome": top["expected_outcome"] if top else "",
        "safety_note": top["safety_note"] if top else "",
        "honest_gap_note": _HONEST_GAP_NOTES.get(intent),
        "extracted_entities": entities,
        "matches": matches,
    }


def parse_import_file(filename: str, content: bytes) -> list[dict[str, Any]]:
    """Parse CSV, Excel (.xlsx/.xls), JSON, or PDF question libraries into structured candidate dicts."""
    ext = Path(filename).suffix.lower()
    rows: list[dict[str, Any]] = []

    if ext == ".json":
        data = json.loads(content.decode("utf-8"))
        if isinstance(data, dict) and "questions" in data:
            data = data["questions"]
        if isinstance(data, list):
            for item in data:
                if isinstance(item, str):
                    rows.append({"question_text": item})
                elif isinstance(item, dict):
                    rows.append(item)
    elif ext == ".csv":
        text = content.decode("utf-8-sig", errors="replace")
        reader = csv.DictReader(io.StringIO(text))
        for r in reader:
            rows.append({k.strip(): v for k, v in r.items() if k})
    elif ext in (".xlsx", ".xls"):
        import pandas as pd
        df = pd.read_excel(io.BytesIO(content))
        rows = df.fillna("").to_dict(orient="records")
    elif ext == ".pdf":
        reader = PdfReader(io.BytesIO(content))
        current_cat = "General healthcare navigation"
        for page in reader.pages:
            txt = page.extract_text() or ""
            for line in txt.splitlines():
                s = line.strip()
                if not s:
                    continue
                if re.match(r"^\d+\.\s+[A-Za-z]", s) and "?" not in s:
                    current_cat = re.sub(r"^\d+\.\s*", "", s).strip()
                    continue
                if s.startswith("•") or s.startswith("-") or s.endswith("?"):
                    q = s.lstrip("•- ").strip()
                    if len(q) >= 8:
                        rows.append({"category": current_cat, "question_text": q})
    else:
        raise ValueError(f"Unsupported file format: {ext}. Use CSV, Excel, JSON, or PDF.")
    return rows


def preview_import_entries(raw_entries: list[dict[str, Any]], db: Session) -> dict[str, Any]:
    """Validate candidate entries and detect exact or semantic duplicates before importing."""
    existing_texts = {
        r.question_text.strip().lower(): r.question_id
        for r in db.query(QuestionLibraryEntry).all()
    }
    seen_batch: set[str] = set()
    valid: list[dict[str, Any]] = []
    duplicates: list[dict[str, Any]] = []
    errors: list[str] = []

    for idx, raw in enumerate(raw_entries, start=1):
        q_text = str(raw.get("question_text") or raw.get("question") or "").strip()
        if len(q_text) < 5:
            errors.append(f"Row {idx}: question_text too short or missing.")
            continue
        norm_key = q_text.lower()
        if norm_key in existing_texts or norm_key in seen_batch:
            duplicates.append({"question_text": q_text, "reason": "Exact duplicate"})
            continue

        top = retrieve_top_matches(q_text, db, top_k=1)
        if top and top[0]["score"] >= 0.88:
            duplicates.append({
                "question_text": q_text,
                "reason": f"High similarity ({top[0]['score']}) to {top[0]['question_id']}",
            })
            continue

        seen_batch.add(norm_key)
        inferred = top[0] if top else {}
        valid.append({
            "question_id": str(raw.get("question_id") or "").strip() or None,
            "category": str(raw.get("category") or inferred.get("category") or "General healthcare navigation").strip(),
            "intent": str(raw.get("intent") or inferred.get("intent") or "navigation").strip(),
            "sub_intent": str(raw.get("sub_intent") or inferred.get("sub_intent") or "").strip(),
            "question_text": q_text,
            "language": str(raw.get("language") or "en").strip(),
            "variations": raw.get("variations") if isinstance(raw.get("variations"), list) else [],
            "entities": raw.get("entities") if isinstance(raw.get("entities"), list) else [],
            "required_info": raw.get("required_info") if isinstance(raw.get("required_info"), list) else [],
            "optional_info": raw.get("optional_info") if isinstance(raw.get("optional_info"), list) else [],
            "follow_up_strategy": str(raw.get("follow_up_strategy") or inferred.get("follow_up_strategy") or "").strip(),
            "expected_outcome": str(raw.get("expected_outcome") or inferred.get("expected_outcome") or "").strip(),
            "capability": str(raw.get("capability") or inferred.get("capability") or "guided_navigation").strip(),
            "safety_note": str(raw.get("safety_note") or inferred.get("safety_note") or "").strip(),
        })

    return {"valid": valid, "duplicates": duplicates, "errors": errors}


def create_library_version(db: Session, note: str, user_id: int | None) -> QuestionLibraryVersion:
    max_v = db.scalar(select(func.max(QuestionLibraryVersion.version_number))) or 0
    next_v = max_v + 1
    entries = db.query(QuestionLibraryEntry).order_by(QuestionLibraryEntry.id.asc()).all()
    snapshot = [
        {
            "question_id": e.question_id,
            "category": e.category,
            "intent": e.intent,
            "sub_intent": e.sub_intent,
            "question_text": e.question_text,
            "language": e.language,
            "variations": e.variations or [],
            "entities": e.entities or [],
            "required_info": e.required_info or [],
            "optional_info": e.optional_info or [],
            "follow_up_strategy": e.follow_up_strategy,
            "expected_outcome": e.expected_outcome,
            "capability": e.capability,
            "safety_note": e.safety_note,
            "enabled": e.enabled,
        }
        for e in entries
    ]
    ver = QuestionLibraryVersion(
        version_number=next_v,
        note=note[:240],
        created_by_user_id=user_id,
        snapshot=snapshot,
        entry_count=len(snapshot),
    )
    db.add(ver)
    db.commit()
    db.refresh(ver)
    return ver


def rollback_library_version(db: Session, version_number: int, user_id: int | None) -> QuestionLibraryVersion:
    ver = db.query(QuestionLibraryVersion).filter(QuestionLibraryVersion.version_number == version_number).first()
    if not ver:
        raise ValueError(f"Version {version_number} not found.")
    db.query(QuestionLibraryEntry).delete()
    db.flush()
    for item in ver.snapshot or []:
        db.add(
            QuestionLibraryEntry(
                question_id=item["question_id"],
                category=item["category"],
                intent=item["intent"],
                sub_intent=item.get("sub_intent", ""),
                question_text=item["question_text"],
                language=item.get("language", "en"),
                variations=item.get("variations", []),
                entities=item.get("entities", []),
                required_info=item.get("required_info", []),
                optional_info=item.get("optional_info", []),
                follow_up_strategy=item.get("follow_up_strategy", ""),
                expected_outcome=item.get("expected_outcome", ""),
                capability=item.get("capability", ""),
                safety_note=item.get("safety_note", ""),
                enabled=bool(item.get("enabled", True)),
                version_number=version_number,
            )
        )
    db.commit()
    return create_library_version(db, f"Rollback to version v{version_number}", user_id)


def commit_import_entries(
    db: Session,
    valid_entries: list[dict[str, Any]],
    filename: str,
    file_format: str,
    skipped_duplicates: int,
    error_count: int,
    user_id: int | None,
) -> dict[str, Any]:
    existing_count = db.scalar(select(func.count(QuestionLibraryEntry.id))) or 0
    next_num = existing_count + 1
    added = 0
    for item in valid_entries:
        qid = item.get("question_id")
        if not qid or db.query(QuestionLibraryEntry).filter(QuestionLibraryEntry.question_id == qid).first():
            qid = f"Q{next_num:03d}"
            while db.query(QuestionLibraryEntry).filter(QuestionLibraryEntry.question_id == qid).first():
                next_num += 1
                qid = f"Q{next_num:03d}"
        db.add(
            QuestionLibraryEntry(
                question_id=qid,
                category=item["category"],
                intent=item["intent"],
                sub_intent=item.get("sub_intent", ""),
                question_text=item["question_text"],
                language=item.get("language", "en"),
                variations=item.get("variations", []),
                entities=item.get("entities", []),
                required_info=item.get("required_info", []),
                optional_info=item.get("optional_info", []),
                follow_up_strategy=item.get("follow_up_strategy", ""),
                expected_outcome=item.get("expected_outcome", ""),
                capability=item.get("capability", ""),
                safety_note=item.get("safety_note", ""),
                enabled=True,
            )
        )
        next_num += 1
        added += 1

    log = QuestionImportLog(
        filename=filename[:200],
        file_format=file_format[:20],
        imported_by_user_id=user_id,
        added_count=added,
        skipped_duplicates=skipped_duplicates,
        error_count=error_count,
    )
    db.add(log)
    db.commit()
    ver = create_library_version(db, f"Imported {added} questions from {filename}", user_id)
    return {"added": added, "version": ver.version_number}
