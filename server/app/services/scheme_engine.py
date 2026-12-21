"""Deterministic eligibility rules engine for TRACE SchemeMatch.

All eligibility evaluations are 100% deterministic from stored SchemeEligibilityRule rows.
An LLM must never determine eligibility or invent rules.
"""
from __future__ import annotations

from typing import Any

from ..models import GovernmentScheme, SchemeEligibilityRule

OUTCOMES = {
    "POTENTIAL_MATCH",
    "MORE_INFORMATION_REQUIRED",
    "CRITERIA_NOT_MATCHED",
    "OFFICIAL_VERIFICATION_REQUIRED",
    "VERIFIED",
}

CRITERION_LABELS = {
    "state": "State of residence",
    "age": "Age",
    "annual_income": "Annual household income (INR)",
    "ration_card_category": "Ration card / beneficiary category",
    "occupation_category": "Occupation / vulnerability category",
    "family_size": "Family size",
    "is_pregnant_or_lactating": "Pregnancy / maternal care status",
    "critical_illness": "Major / life-threatening illness",
}


def _evaluate_rule(rule: SchemeEligibilityRule, answers: dict[str, Any]) -> tuple[str, str]:
    """Return ('match' | 'unmet' | 'missing', detail)."""
    key = rule.criterion_key
    raw = answers.get(key)
    if raw is None or raw == "":
        return "missing", CRITERION_LABELS.get(key, key.replace("_", " "))

    expected = (rule.expected_value or {}).get("value")
    op = rule.operator

    try:
        if op == "eq":
            matched = str(raw).strip().lower() == str(expected).strip().lower()
        elif op == "in":
            allowed = [str(v).strip().lower() for v in (expected or [])]
            if "all india" in allowed:
                matched = True
            else:
                matched = str(raw).strip().lower() in allowed
        elif op == "gte":
            matched = float(raw) >= float(expected)
        elif op == "lte":
            matched = float(raw) <= float(expected)
        elif op == "bool_true":
            matched = bool(raw) is True
        else:
            matched = False
    except (TypeError, ValueError):
        return "unmet", rule.explanation or f"{key} does not meet rule requirement"

    if matched:
        return "match", rule.explanation or f"{key} matched"
    return "unmet", rule.explanation or f"{key} did not match"


def evaluate_scheme(
    scheme: GovernmentScheme,
    answers: dict[str, Any],
    official_verified: bool = False,
) -> dict[str, Any]:
    """Deterministically evaluate a single scheme against patient answers."""
    rules = list(scheme.rules or [])
    matched_criteria: list[str] = []
    unmet_criteria: list[str] = []
    missing_information: list[str] = []

    # 1. Evaluate state and mandatory rules (AND)
    mandatory_rules = [r for r in rules if r.criterion_type in ("state", "mandatory")]
    for rule in mandatory_rules:
        outcome, detail = _evaluate_rule(rule, answers)
        if outcome == "match":
            matched_criteria.append(detail)
        elif outcome == "missing":
            if rule.required:
                missing_information.append(detail)
        else:
            unmet_criteria.append(detail)

    # 2. Evaluate alternative rule groups (within a group, at least one rule must match)
    alt_groups: dict[str, list[SchemeEligibilityRule]] = {}
    for rule in rules:
        if rule.criterion_type == "alternative":
            alt_groups.setdefault(rule.rule_group or "alt", []).append(rule)

    for _group_name, group_rules in alt_groups.items():
        group_matched: list[str] = []
        group_unmet: list[str] = []
        group_missing: list[str] = []
        for rule in group_rules:
            outcome, detail = _evaluate_rule(rule, answers)
            if outcome == "match":
                group_matched.append(detail)
            elif outcome == "missing":
                group_missing.append(detail)
            else:
                group_unmet.append(detail)

        if group_matched:
            matched_criteria.extend(group_matched)
        elif group_missing:
            for m in group_missing:
                if m not in missing_information:
                    missing_information.append(m)
        else:
            unmet_criteria.extend(group_unmet)

    # Deduplicate while preserving order
    matched_criteria = list(dict.fromkeys(matched_criteria))
    unmet_criteria = list(dict.fromkeys(unmet_criteria))
    missing_information = list(dict.fromkeys(missing_information))

    # 3. Determine deterministic status
    if unmet_criteria:
        status = "CRITERIA_NOT_MATCHED"
        explanation = (
            f"Based on the answers provided, one or more eligibility criteria for {scheme.name} "
            "were not met. Please review the unmet criteria or verify directly on the official portal."
        )
    elif missing_information:
        status = "MORE_INFORMATION_REQUIRED"
        explanation = (
            f"More information is needed ({', '.join(missing_information)}) to assess whether your profile "
            f"may match {scheme.name}."
        )
    elif official_verified and scheme.official_verification_url:
        status = "VERIFIED"
        explanation = (
            f"Confirmed via the authorized official verification source for {scheme.name}."
        )
    elif scheme.official_verification_url:
        status = "OFFICIAL_VERIFICATION_REQUIRED"
        explanation = (
            f"Your profile appears consistent with the core eligibility criteria for {scheme.name}. "
            "Official portal verification is still required to confirm beneficiary status."
        )
    else:
        status = "POTENTIAL_MATCH"
        explanation = (
            f"Your profile appears to be a potential match for {scheme.name}. "
            "This is not official approval; verify eligibility with the administering authority."
        )

    return {
        "scheme_id": scheme.id,
        "scheme_slug": scheme.slug,
        "scheme_name": scheme.name,
        "status": status,
        "matched_criteria": matched_criteria,
        "unmet_criteria": unmet_criteria,
        "missing_information": missing_information,
        "explanation": explanation,
        "evaluated_rule_version": scheme.rule_version,
        "source_verification_note": (
            f"Source: {scheme.official_source_url or 'Needs verification'} • "
            f"Last verified: {scheme.last_verified_at}"
        ),
    }
