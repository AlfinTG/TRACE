"""TRACE SchemeMatch API routes: catalogue, deterministic eligibility engine, checklists, and history."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import (
    AdminAuditLog,
    FamilyMember,
    GovernmentScheme,
    SchemeEligibilityAssessment,
    User,
)
from ..security import get_current_user, require_admin, require_user
from ..services.scheme_engine import evaluate_scheme

router = APIRouter(prefix="/api/schemes", tags=["schemes"])


class AnswersIn(BaseModel):
    state: str | None = Field(default=None, max_length=60)
    district: str | None = Field(default=None, max_length=80)
    age: int | None = Field(default=None, ge=0, le=120)
    family_size: int | None = Field(default=None, ge=1, le=30)
    annual_income: int | None = Field(default=None, ge=0, le=100_000_000)
    occupation_category: str | None = Field(default=None, max_length=60)
    ration_card_category: str | None = Field(default=None, max_length=60)
    is_pregnant_or_lactating: bool | None = None
    critical_illness: bool | None = None


class EvaluateIn(BaseModel):
    family_member_id: int | None = None
    scheme_slugs: list[str] | None = None
    answers: AnswersIn


class ActivePatchIn(BaseModel):
    is_active: bool


def _serialize_scheme(s: GovernmentScheme, include_details: bool = False) -> dict:
    data = {
        "id": s.id,
        "slug": s.slug,
        "name": s.name,
        "description": s.description,
        "authority": s.authority,
        "applicable_states": s.applicable_states or [],
        "category": s.category,
        "beneficiary_categories": s.beneficiary_categories or [],
        "benefits_summary": s.benefits_summary,
        "limitations_summary": s.limitations_summary,
        "verification_instructions": s.verification_instructions,
        "official_source_url": s.official_source_url,
        "official_verification_url": s.official_verification_url,
        "application_url": s.application_url,
        "last_verified_at": s.last_verified_at,
        "rule_version": s.rule_version,
        "is_active": s.is_active,
    }
    if include_details:
        data["rules"] = [
            {
                "id": r.id,
                "criterion_key": r.criterion_key,
                "criterion_type": r.criterion_type,
                "operator": r.operator,
                "expected_value": r.expected_value,
                "required": r.required,
                "rule_group": r.rule_group,
                "explanation": r.explanation,
                "source_reference": r.source_reference,
            }
            for r in (s.rules or [])
        ]
        data["document_requirements"] = [
            {
                "id": d.id,
                "document_type": d.document_type,
                "title": d.title,
                "description": d.description,
                "mandatory": d.mandatory,
                "applicable_condition": d.applicable_condition,
            }
            for d in (s.document_requirements or [])
        ]
    return data


def _serialize_assessment(a: SchemeEligibilityAssessment) -> dict:
    return {
        "id": a.id,
        "scheme_id": a.scheme_id,
        "scheme_slug": a.scheme.slug if a.scheme else "",
        "scheme_name": a.scheme.name if a.scheme else "",
        "benefits_summary": a.scheme.benefits_summary if a.scheme else "",
        "official_verification_url": a.scheme.official_verification_url if a.scheme else "",
        "application_url": a.scheme.application_url if a.scheme else "",
        "family_member_id": a.family_member_id,
        "status": a.status,
        "matched_criteria": a.matched_criteria or [],
        "unmet_criteria": a.unmet_criteria or [],
        "missing_information": a.missing_information or [],
        "explanation": a.explanation,
        "evaluated_rule_version": a.evaluated_rule_version,
        "source_verification_note": a.source_verification_note,
        "assessed_at": a.assessed_at.isoformat() if a.assessed_at else None,
    }


@router.get("")
def list_schemes(
    state: str | None = Query(default=None, max_length=60),
    category: str | None = Query(default=None, max_length=60),
    include_inactive: bool = False,
    db: Session = Depends(get_db),
    user: User | None = Depends(get_current_user),
):
    stmt = select(GovernmentScheme).order_by(GovernmentScheme.id.asc())
    if not (include_inactive and user and user.role == "admin"):
        stmt = stmt.where(GovernmentScheme.is_active.is_(True))
    rows = list(db.scalars(stmt))
    if state:
        st_lower = state.strip().lower()
        rows = [
            s
            for s in rows
            if any(x.lower() in ("all india", st_lower) for x in (s.applicable_states or []))
        ]
    if category:
        cat_lower = category.strip().lower()
        rows = [s for s in rows if s.category.lower() == cat_lower]
    return {"schemes": [_serialize_scheme(s) for s in rows], "count": len(rows)}


@router.get("/assessments/history")
def assessment_history(
    db: Session = Depends(get_db),
    user: User = Depends(require_user),
):
    rows = list(
        db.scalars(
            select(SchemeEligibilityAssessment)
            .where(SchemeEligibilityAssessment.user_id == user.id)
            .order_by(SchemeEligibilityAssessment.assessed_at.desc(), SchemeEligibilityAssessment.id.desc())
            .limit(50)
        )
    )
    return {"assessments": [_serialize_assessment(a) for a in rows]}


@router.get("/assessments/{assessment_id}")
def get_assessment(
    assessment_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_user),
):
    row = db.get(SchemeEligibilityAssessment, assessment_id)
    if row is None or row.user_id != user.id:
        raise HTTPException(status_code=404, detail="Assessment not found.")
    return {"assessment": _serialize_assessment(row)}


@router.post("/assessments/evaluate", status_code=status.HTTP_201_CREATED)
def evaluate_eligibility(
    payload: EvaluateIn,
    db: Session = Depends(get_db),
    user: User = Depends(require_user),
):
    if payload.family_member_id is not None:
        member = db.get(FamilyMember, payload.family_member_id)
        if member is None or member.user_id != user.id:
            raise HTTPException(status_code=404, detail="Family profile not found.")

    stmt = select(GovernmentScheme).where(GovernmentScheme.is_active.is_(True)).order_by(GovernmentScheme.id.asc())
    if payload.scheme_slugs:
        stmt = stmt.where(GovernmentScheme.slug.in_(payload.scheme_slugs))
    schemes = list(db.scalars(stmt))
    if not schemes:
        raise HTTPException(status_code=404, detail="No active schemes found to evaluate.")

    answers_dict = payload.answers.model_dump(exclude_none=True)
    saved_rows: list[SchemeEligibilityAssessment] = []
    for scheme in schemes:
        res = evaluate_scheme(scheme, answers_dict, official_verified=False)
        row = SchemeEligibilityAssessment(
            user_id=user.id,
            family_member_id=payload.family_member_id,
            scheme_id=scheme.id,
            status=res["status"],
            answers=answers_dict,
            matched_criteria=res["matched_criteria"],
            unmet_criteria=res["unmet_criteria"],
            missing_information=res["missing_information"],
            explanation=res["explanation"],
            evaluated_rule_version=res["evaluated_rule_version"],
            source_verification_note=res["source_verification_note"],
        )
        db.add(row)
        saved_rows.append(row)

    db.commit()
    for r in saved_rows:
        db.refresh(r)

    serialized = [_serialize_assessment(r) for r in saved_rows]
    summary = {
        "total_evaluated": len(serialized),
        "potential_or_verification": sum(1 for x in serialized if x["status"] in ("POTENTIAL_MATCH", "OFFICIAL_VERIFICATION_REQUIRED", "VERIFIED")),
        "more_info_required": sum(1 for x in serialized if x["status"] == "MORE_INFORMATION_REQUIRED"),
        "criteria_not_matched": sum(1 for x in serialized if x["status"] == "CRITERIA_NOT_MATCHED"),
    }
    return {"summary": summary, "assessments": serialized}


@router.get("/{slug}")
def get_scheme(slug: str, db: Session = Depends(get_db)):
    scheme = db.scalar(select(GovernmentScheme).where(GovernmentScheme.slug == slug))
    if scheme is None:
        raise HTTPException(status_code=404, detail="Scheme not found.")
    return {"scheme": _serialize_scheme(scheme, include_details=True)}


@router.get("/{slug}/checklist")
def get_scheme_checklist(slug: str, db: Session = Depends(get_db)):
    scheme = db.scalar(select(GovernmentScheme).where(GovernmentScheme.slug == slug))
    if scheme is None:
        raise HTTPException(status_code=404, detail="Scheme not found.")
    return {
        "scheme_slug": scheme.slug,
        "scheme_name": scheme.name,
        "documents": [
            {
                "id": d.id,
                "document_type": d.document_type,
                "title": d.title,
                "description": d.description,
                "mandatory": d.mandatory,
                "applicable_condition": d.applicable_condition,
            }
            for d in (scheme.document_requirements or [])
        ],
        "disclaimer": "Uploading or checking off documents here does not represent official government verification.",
    }


@router.get("/{slug}/verification")
def get_scheme_verification(slug: str, db: Session = Depends(get_db)):
    scheme = db.scalar(select(GovernmentScheme).where(GovernmentScheme.slug == slug))
    if scheme is None:
        raise HTTPException(status_code=404, detail="Scheme not found.")
    return {
        "scheme_slug": scheme.slug,
        "scheme_name": scheme.name,
        "verification_instructions": scheme.verification_instructions,
        "official_verification_url": scheme.official_verification_url,
        "application_url": scheme.application_url,
        "official_source_url": scheme.official_source_url,
        "last_verified_at": scheme.last_verified_at,
    }


@router.patch("/{slug}/active")
def toggle_scheme_active(
    slug: str,
    payload: ActivePatchIn,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    scheme = db.scalar(select(GovernmentScheme).where(GovernmentScheme.slug == slug))
    if scheme is None:
        raise HTTPException(status_code=404, detail="Scheme not found.")
    prev = scheme.is_active
    scheme.is_active = payload.is_active
    db.add(
        AdminAuditLog(
            admin_user_id=admin.id,
            admin_email=admin.email,
            modified_table="government_schemes",
            record_id=scheme.slug,
            operation="update",
            previous_value={"is_active": prev},
            new_value={"is_active": payload.is_active},
        )
    )
    db.commit()
    db.refresh(scheme)
    return {"scheme": _serialize_scheme(scheme)}
