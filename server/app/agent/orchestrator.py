"""Central TRACE Agent Orchestrator and Approval-First Execution Engine."""
from __future__ import annotations

import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy.orm import Session

import ai

from ..models import (
    AgentActivityLog,
    AgentApproval,
    AgentMessage,
    AgentSession,
    AgentTask,
    AgentTaskStep,
    Facility,
    HealthProfile,
    ProviderEnquiry,
    User,
)
from .registry import TOOL_REGISTRY
from .safety import check_emergency_first, compute_action_hash, detect_prompt_injection, verify_approval_for_execution


def _log_event(db: Session, user: User, event_type: str, task_id: int | None = None, meta: dict | None = None) -> None:
    db.add(
        AgentActivityLog(
            task_id=task_id,
            user_id=user.id,
            organization_id=user.organization_id,
            event_type=event_type,
            event_meta=meta or {},
        )
    )


def _match_treatment_slug(text: str) -> str:
    lower = text.lower()
    mapping = [
        ("knee replacement", "knee_replacement"),
        ("knee", "knee_replacement"),
        ("cataract", "cataract_surgery"),
        ("angioplasty", "angioplasty"),
        ("heart", "angioplasty"),
        ("mri", "mri_knee"),
        ("ct", "ct_scan"),
        ("x-ray", "xray"),
        ("xray", "xray"),
        ("delivery", "normal_delivery"),
        ("c-section", "c_section"),
        ("gallbladder", "gallbladder_removal"),
        ("appendectomy", "appendectomy"),
        ("dialysis", "dialysis_session"),
        ("diabetes", "diabetes_annual"),
        ("fever", "fever_workup"),
        ("blood", "blood_count"),
    ]
    for phrase, slug in mapping:
        if phrase in lower:
            return slug
    return "general_consultation"


def _detect_city(text: str, default_city: str = "Indore") -> str:
    if "bhopal" in text.lower():
        return "Bhopal"
    if "indore" in text.lower():
        return "Indore"
    return default_city


def _has_explicit_treatment(text: str) -> bool:
    lower = text.lower()
    keywords = (
        "knee", "cataract", "angioplasty", "heart", "mri", "ct", "x-ray", "xray",
        "delivery", "c-section", "gallbladder", "appendectomy", "dialysis",
        "diabetes", "fever", "blood", "consultation",
    )
    return any(k in lower for k in keywords)


def _needs_clarification(session: AgentSession, current_message: str, db: Session, user: User) -> tuple[str, list[str]] | None:
    """Ask intelligent follow-up questions before running a broad coordination request."""
    if session.surface != "patient":
        return None
    if detect_prompt_injection(current_message) or check_emergency_first(current_message):
        return None

    history = (
        db.query(AgentMessage)
        .filter(AgentMessage.session_id == session.id)
        .order_by(AgentMessage.id.asc())
        .all()
    )
    combined_user_text = " ".join([m.content for m in history if m.role == "user"] + [current_message])
    lower = combined_user_text.lower()

    is_broad_organize = any(k in lower for k in ("organize", "coordinate", "plan my", "help me", "father", "mother", "family"))
    if not is_broad_organize:
        return None

    has_city = "indore" in lower or "bhopal" in lower
    has_treatment = _has_explicit_treatment(combined_user_text)

    if not has_treatment:
        return (
            "I can help coordinate that. What treatment or procedure is needed (for example: knee replacement, cataract surgery, or a specialist consultation), and which city — Indore or Bhopal?",
            ["Knee replacement in Indore", "Cataract surgery in Bhopal", "Specialist consultation in Indore"],
        )

    if not has_city:
        prof = db.get(HealthProfile, user.id)
        if not (prof and prof.consent and prof.city):
            return (
                "Which city are you looking for care in — Indore or Bhopal? You can also mention if you have a preferred hospital or insurance.",
                ["Indore", "Bhopal"],
            )
    return None


def _build_conversational_outcome(task: AgentTask) -> tuple[str, list[dict[str, Any]]]:
    """Turn internal task steps & results into plain-language conversation + clean cards (no tool names/IDs)."""
    cards: list[dict[str, Any]] = []
    parts: list[str] = []

    if task.intent == "emergency":
        return task.final_response, [{"type": "emergency", "message": task.final_response}]
    if task.intent == "blocked_injection":
        return task.final_response, []

    for step in sorted(task.steps, key=lambda s: s.step_order):
        res = step.result_summary or {}
        if step.status == "COMPLETED":
            if "hospitals" in res:
                hosps = res.get("hospitals") or []
                cards.append({"type": "hospitals", "city": res.get("city"), "hospitals": hosps})
                if hosps:
                    names = ", ".join(h["name"] for h in hosps[:3])
                    parts.append(f"I checked hospitals in {res.get('city')} and found {len(hosps)} options including {names}.")
                else:
                    parts.append(f"I checked hospitals in {res.get('city')}, but none matched those filters.")
            elif "mid" in res and "low" in res and "high" in res:
                cards.append({
                    "type": "estimate",
                    "treatment_name": res.get("treatment_name"),
                    "city": res.get("city"),
                    "low": res.get("low"),
                    "mid": res.get("mid"),
                    "high": res.get("high"),
                    "disclaimer": res.get("disclaimer"),
                })
                parts.append(
                    f"For {res.get('treatment_name')} in {res.get('city')}, the indicative cost range is ₹{res.get('low'):,} to ₹{res.get('high'):,} (not a guaranteed final bill)."
                )
            elif "results" in res and "evaluated" in res:
                cards.append({"type": "schemes", "evaluated": res.get("evaluated"), "results": res.get("results")})
                parts.append(f"I checked {res.get('evaluated')} government healthcare schemes against your profile details.")
            elif "verdict" in res:
                cards.append({
                    "type": "bill_check",
                    "verdict": res.get("verdict"),
                    "quoted_total": res.get("quoted_total"),
                    "benchmark_low": res.get("benchmark_low"),
                    "benchmark_high": res.get("benchmark_high"),
                    "summary": res.get("summary"),
                })
                parts.append(str(res.get("summary") or "I reviewed the hospital bill against city benchmarks."))
            elif "total_count" in res and "abnormal_count" in res:
                cards.append({
                    "type": "report",
                    "total_count": res.get("total_count"),
                    "abnormal_count": res.get("abnormal_count"),
                    "summary": res.get("summary"),
                    "disclaimer": res.get("disclaimer"),
                })
                parts.append(str(res.get("summary") or "I reviewed the lab report values."))
            elif "document_qa" in res:
                cards.append({
                    "type": "document_qa",
                    "document_id": res.get("document_id"),
                    "document_title": res.get("document_title"),
                    "answer": res.get("answer"),
                    "citations": res.get("citations") or [],
                    "disclaimer": res.get("disclaimer"),
                })
                parts.append(str(res.get("answer") or ""))
            elif "document_compare" in res:
                cards.append({
                    "type": "document_compare",
                    "first_document": res.get("first_document"),
                    "second_document": res.get("second_document"),
                    "comparisons": res.get("comparisons") or [],
                    "summary": res.get("summary"),
                    "disclaimer": res.get("disclaimer"),
                })
                parts.append(str(res.get("summary") or ""))
            elif "link" in res:
                cards.append({"type": "created_record", "title": res.get("title"), "link": res.get("link")})
                parts.append(f"Saved \"{res.get('title')}\" to your TRACE account.")
        elif step.status == "FAILED":
            parts.append(f"One check could not be completed ({step.error_detail}).")

    pending = [a for a in task.approvals if a.status == "PENDING"]
    for ap in pending:
        cards.append({
            "type": "approval",
            "approval_id": ap.id,
            "prompt": f"Would you like me to proceed with: {ap.action_summary}?",
            "detail": "Nothing is saved to your account until you confirm.",
            "status": ap.status,
        })
    if pending:
        parts.append("Please confirm below if you would like me to save this to your account.")

    if not parts:
        parts.append(task.final_response or "Here is what I found.")
    return " ".join(parts), cards


def handle_conversational_turn(
    session: AgentSession,
    user_message: str,
    db: Session,
    user: User,
) -> dict[str, Any]:
    """Handle a conversational turn: ask follow-ups if needed, else orchestrate & reply naturally."""
    db.add(AgentMessage(session_id=session.id, user_id=user.id, role="user", content=user_message))
    db.flush()

    clarification = _needs_clarification(session, user_message, db, user)
    if clarification is not None:
        question, quick_replies = clarification
        msg = AgentMessage(
            session_id=session.id,
            user_id=user.id,
            role="assistant",
            content=question,
            cards=[],
            quick_replies=quick_replies,
        )
        db.add(msg)
        db.commit()
        return {"clarification": True, "task": None}

    history = (
        db.query(AgentMessage)
        .filter(AgentMessage.session_id == session.id, AgentMessage.role == "user")
        .order_by(AgentMessage.id.asc())
        .all()
    )
    objective = " — ".join(m.content for m in history[-3:]) if len(history) > 1 else user_message
    task = start_agent_task(session, objective, db, user)
    reply_text, cards = _build_conversational_outcome(task)
    db.add(
        AgentMessage(
            session_id=session.id,
            user_id=user.id,
            role="assistant",
            content=reply_text,
            task_id=task.id,
            cards=cards,
            quick_replies=[],
        )
    )
    db.commit()
    return {"clarification": False, "task": task}


def _plan_steps(objective: str, surface: str, user: User, db: Session) -> tuple[str, list[dict[str, Any]]]:
    lower = objective.lower()
    city = _detect_city(objective)
    if user.role == "patient":
        prof = db.get(HealthProfile, user.id)
        if prof and prof.consent and prof.city and "bhopal" not in lower and "indore" not in lower:
            city = prof.city

    if surface == "provider" and user.role in ("staff", "admin"):
        if any(k in lower for k in ("draft", "reply", "respond")):
            enq = (
                db.query(ProviderEnquiry)
                .filter(ProviderEnquiry.organization_id == user.organization_id, ProviderEnquiry.status == "pending")
                .order_by(ProviderEnquiry.id.asc())
                .first()
            )
            steps = [
                {
                    "description": "Retrieve pending enquiries for your organization",
                    "tool_name": "list_provider_enquiries",
                    "parameters": {"status": "pending"},
                }
            ]
            if enq:
                steps.append(
                    {
                        "description": f"Save response draft for enquiry #{enq.id} ({enq.patient_name})",
                        "tool_name": "draft_enquiry_reply",
                        "parameters": {
                            "enquiry_id": enq.id,
                            "draft_reply": (
                                f"Hello {enq.patient_name}, thank you for contacting us. "
                                "Our coordinator has reviewed your enquiry and will share the relevant hospital guidance shortly."
                            ),
                        },
                    }
                )
            return "provider_enquiry_workflow", steps
        return "provider_enquiry_workflow", [
            {
                "description": "Retrieve organization enquiries",
                "tool_name": "list_provider_enquiries",
                "parameters": {},
            }
        ]

    # Patient surface intents
    if any(k in lower for k in ("discharge summary", "my prescription", "previous prescription", "uploaded document", "document library", "last two", "previous report", "my report", "my hospital bill", "previous medical")):
        cat_hint = None
        if "discharge" in lower:
            cat_hint = "discharge_summary"
        elif "prescription" in lower:
            cat_hint = "prescription"
        elif "bill" in lower:
            cat_hint = "hospital_bill"
        elif "blood" in lower or "lab" in lower or "report" in lower:
            cat_hint = "lab_report"
        return "document_library_query", [
            {
                "description": "Search and analyze authorized documents in your Document Library",
                "tool_name": "query_user_documents",
                "parameters": {
                    "question": objective,
                    "category_hint": cat_hint,
                    "compare_latest": "compare" in lower or "last two" in lower,
                },
            }
        ]

    if any(k in lower for k in ("scheme", "ayushman", "pmjay", "pm-jay", "niramayam", "benefit", "yojana")):
        return "scheme_check", [
            {
                "description": "Run deterministic SchemeMatch eligibility check",
                "tool_name": "evaluate_schemes",
                "parameters": {"state": "Madhya Pradesh"},
            }
        ]

    if any(k in lower for k in ("hemoglobin", "wbc", "platelet", "glucose", "tsh", "report")):
        return "report_analysis", [
            {
                "description": "Analyze medical report values deterministically",
                "tool_name": "summarize_report",
                "parameters": {"text": objective},
            }
        ]

    if any(k in lower for k in ("bill", "invoice", "charged", "overcharg")):
        nums = re.findall(r"\d{3,7}", objective.replace(",", ""))
        quoted = float(nums[0]) if nums else 150000.0
        slug = _match_treatment_slug(objective)
        return "bill_review", [
            {
                "description": "Compare quoted bill against city reference benchmark",
                "tool_name": "bill_check",
                "parameters": {"treatment_id": slug, "city": city, "hospital_type": "private", "quoted_total": quoted},
            }
        ]

    if any(k in lower for k in ("journey", "organize", "coordinate", "track", "schedule", "plan my")):
        slug = _match_treatment_slug(objective)
        fac = db.query(Facility).filter(Facility.city == city).order_by(Facility.id.asc()).first()
        return "journey_creation", [
            {
                "description": f"Find matching hospitals in {city}",
                "tool_name": "search_hospitals",
                "parameters": {"city": city, "limit": 3},
            },
            {
                "description": f"Estimate indicative cost for {slug.replace('_', ' ')} in {city}",
                "tool_name": "estimate_cost",
                "parameters": {"treatment_id": slug, "city": city, "hospital_type": "private", "room_class": "semi_private"},
            },
            {
                "description": f"Create Treatment Journey for {slug.replace('_', ' ')}",
                "tool_name": "create_treatment_journey",
                "parameters": {
                    "title": f"{slug.replace('_', ' ').title()} Journey ({city})",
                    "condition": slug.replace("_", " ").title(),
                    "treatment_slug": slug,
                    "hospital_id": fac.id if fac else None,
                    "doctor_name": "Consulting Specialist",
                    "include_initial_milestone": True,
                },
            },
        ]

    if any(k in lower for k in ("care plan", "budget")):
        slug = _match_treatment_slug(objective)
        return "care_plan_creation", [
            {
                "description": f"Estimate indicative cost for {slug.replace('_', ' ')} in {city}",
                "tool_name": "estimate_cost",
                "parameters": {"treatment_id": slug, "city": city, "hospital_type": "private", "room_class": "semi_private"},
            },
            {
                "description": f"Create persistent Care Plan for {slug.replace('_', ' ')}",
                "tool_name": "create_care_plan",
                "parameters": {"title": f"{slug.replace('_', ' ').title()} Plan", "treatment_id": slug, "city": city, "patient_relation": "Self"},
            },
        ]

    if any(k in lower for k in ("cost", "price", "estimate", "how much")):
        slug = _match_treatment_slug(objective)
        return "cost_estimate", [
            {
                "description": f"Estimate indicative cost for {slug.replace('_', ' ')} in {city}",
                "tool_name": "estimate_cost",
                "parameters": {"treatment_id": slug, "city": city, "hospital_type": "private", "room_class": "semi_private"},
            },
            {
                "description": f"List hospitals in {city}",
                "tool_name": "search_hospitals",
                "parameters": {"city": city, "limit": 3},
            },
        ]

    # Default discovery / triage-backed hospital search
    triage = ai.predict_specialty(objective)
    sp = triage.get("specialty") or "general_medicine"
    return "discovery", [
        {
            "description": f"Find {sp.replace('_', ' ')} hospitals in {city}",
            "tool_name": "search_hospitals",
            "parameters": {"city": city, "specialty": sp, "limit": 3},
        }
    ]


def _execute_step(step: AgentTaskStep, db: Session, user: User) -> bool:
    spec = TOOL_REGISTRY.get(step.tool_name)
    if spec is None:
        step.status = "FAILED"
        step.error_detail = f"Unregistered tool: {step.tool_name}"
        return False
    if user.role not in spec.allowed_roles:
        step.status = "FAILED"
        step.error_detail = f"Role '{user.role}' is not permitted to run '{spec.name}'."
        return False

    try:
        validated = spec.schema(**(step.parameters or {})).model_dump()
        step.status = "EXECUTING"
        result = spec.handler(validated, db, user)
        step.result_summary = result
        step.status = "COMPLETED"
        step.executed_at = datetime.now(timezone.utc).replace(tzinfo=None)
        return True
    except Exception as exc:
        step.status = "FAILED"
        step.error_detail = str(exc)[:380]
        return False


def start_agent_task(
    session: AgentSession,
    objective: str,
    db: Session,
    user: User,
) -> AgentTask:
    # 1. Prompt injection screening
    inj = detect_prompt_injection(objective)
    if inj:
        task = AgentTask(
            session_id=session.id,
            user_id=user.id,
            organization_id=user.organization_id if session.surface == "provider" else None,
            objective=objective[:1200],
            intent="blocked_injection",
            status="CANCELLED",
            final_response="Request blocked by TRACE Safety Gateway: untrusted instruction override detected.",
        )
        db.add(task)
        db.flush()
        _log_event(db, user, "safety_blocked_injection", task.id, {"pattern": inj})
        db.commit()
        db.refresh(task)
        return task

    # 2. Emergency red-flag screening first (patient surface)
    if session.surface == "patient":
        em = check_emergency_first(objective)
        if em:
            task = AgentTask(
                session_id=session.id,
                user_id=user.id,
                objective=objective[:1200],
                intent="emergency",
                status="COMPLETED",
                final_response=em.get("emergency_message") or "Emergency warning signs detected. Call 112 or 108 immediately.",
            )
            db.add(task)
            db.flush()
            _log_event(db, user, "emergency_escalated", task.id, {"red_flag": em.get("red_flag")})
            db.commit()
            db.refresh(task)
            return task

    # 3. Intent & Task Planning
    intent, planned = _plan_steps(objective, session.surface, user, db)
    org_id = user.organization_id if session.surface == "provider" else None
    task = AgentTask(
        session_id=session.id,
        user_id=user.id,
        organization_id=org_id,
        objective=objective[:1200],
        intent=intent,
        status="PLANNING",
    )
    db.add(task)
    db.flush()
    _log_event(db, user, "task_created", task.id, {"intent": intent, "steps": len(planned)})

    prev_step_id: int | None = None
    now = datetime.now(timezone.utc).replace(tzinfo=None)

    for idx, item in enumerate(planned, start=1):
        spec = TOOL_REGISTRY[item["tool_name"]]
        step = AgentTaskStep(
            task_id=task.id,
            step_order=idx,
            description=item["description"],
            tool_name=spec.name,
            parameters=item["parameters"],
            depends_on_step_id=prev_step_id,
            expected_output=spec.description,
            requires_approval=spec.requires_approval,
            status="AWAITING_APPROVAL" if spec.requires_approval else "PENDING",
            idempotency_key=f"{task.id}-{idx}-{secrets.token_hex(6)}",
        )
        db.add(step)
        db.flush()
        prev_step_id = step.id

        if spec.requires_approval:
            action_hash = compute_action_hash(spec.name, step.parameters, user.id, org_id)
            approval = AgentApproval(
                task_id=task.id,
                step_id=step.id,
                user_id=user.id,
                organization_id=org_id,
                action_name=spec.name,
                action_summary=step.description,
                parameters=step.parameters,
                action_hash=action_hash,
                status="PENDING",
                expires_at=now + timedelta(hours=24),
            )
            db.add(approval)
            _log_event(db, user, "approval_requested", task.id, {"tool": spec.name})
        else:
            ok = _execute_step(step, db, user)
            _log_event(db, user, "read_tool_executed" if ok else "tool_failed", task.id, {"tool": spec.name, "ok": ok})

    # 4. Summarize task state
    steps = list(task.steps)
    if any(s.status == "FAILED" for s in steps):
        task.status = "PARTIALLY_COMPLETED" if any(s.status == "COMPLETED" for s in steps) else "FAILED"
        task.final_response = "One or more steps failed. Review the step details and retry if appropriate."
    elif any(s.status == "AWAITING_APPROVAL" for s in steps):
        task.status = "AWAITING_APPROVAL"
        task.final_response = "Read-only checks are complete. Please review and approve the proposed action(s) below before execution."
    else:
        task.status = "COMPLETED"
        task.final_response = "All requested steps completed successfully."

    db.commit()
    db.refresh(task)
    return task


def approve_and_execute(approval: AgentApproval, db: Session, user: User) -> tuple[bool, str, AgentTask]:
    ok, reason = verify_approval_for_execution(approval, user)
    task = db.get(AgentTask, approval.task_id)
    assert task is not None
    if not ok:
        db.commit()
        return False, reason, task

    step = db.get(AgentTaskStep, approval.step_id)
    if step is None or step.status == "COMPLETED":
        return False, "Step already executed or missing (duplicate execution prevented).", task

    approval.status = "EXECUTING"
    db.flush()
    success = _execute_step(step, db, user)
    if success:
        approval.status = "COMPLETED"
        _log_event(db, user, "approved_action_executed", task.id, {"tool": step.tool_name, "approval_id": approval.id})
    else:
        approval.status = "FAILED"
        _log_event(db, user, "approved_action_failed", task.id, {"tool": step.tool_name, "error": step.error_detail})

    steps = list(task.steps)
    if all(s.status == "COMPLETED" for s in steps):
        task.status = "COMPLETED"
        task.final_response = "Approved action executed and verified."
    elif any(s.status == "FAILED" for s in steps):
        task.status = "PARTIALLY_COMPLETED"
        task.final_response = "An approved step encountered an error."

    db.commit()
    db.refresh(task)
    return success, ("Executed" if success else step.error_detail), task
