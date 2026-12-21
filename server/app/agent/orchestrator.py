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
    HealthcareContext,
    ProviderEnquiry,
    User,
)
from .registry import TOOL_REGISTRY
from .safety import check_emergency_first, compute_action_hash, detect_prompt_injection, verify_approval_for_execution
from ..services.blood_intelligence import classify_blood_subintent, parse_blood_component, parse_blood_group, parse_blood_location
from ..services.question_intelligence import interpret_query
from ..routers.context import upsert_healthcare_context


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


def _detect_specialty(text: str) -> str | None:
    lower = text.lower()
    mapping = (
        (("cardiolog", "heart", "angioplasty", "chest"), "cardiology"),
        (("orthoped", "knee", "bone", "fracture", "joint"), "orthopedics"),
        (("ophthalm", "eye", "cataract", "vision"), "ophthalmology"),
        (("gynecolog", "maternity", "delivery", "c-section", "pregnan"), "obstetrics"),
        (("pediatr", "child", "baby"), "pediatrics"),
        (("neuro", "headache", "migraine", "dizzy", "stroke"), "neurology"),
        (("gastro", "stomach", "gallbladder", "appendix", "appendectomy"), "gastroenterology"),
        (("nephro", "kidney", "dialysis"), "nephrology"),
        (("derma", "skin", "rash"), "dermatology"),
        (("ent", "ear", "nose", "throat", "sinus"), "ent"),
        (("dental", "tooth", "teeth"), "dental"),
    )
    for kws, sp in mapping:
        if any(k in lower for k in kws):
            return sp
    return None


def _extract_conversation_context(
    combined_text: str,
    current_message: str,
    user: User,
    db: Session,
) -> dict[str, Any]:
    """Extract structured healthcare context from conversation history + consented HealthProfile."""
    lower = combined_text.lower()
    prof = db.get(HealthProfile, user.id) if user.role == "patient" else None
    has_profile_city = bool(prof and prof.consent and prof.city)

    city: str | None = None
    if "bhopal" in lower:
        city = "Bhopal"
    elif "indore" in lower:
        city = "Indore"
    elif has_profile_city and prof is not None:
        city = prof.city

    state: str | None = None
    if any(k in lower for k in ("madhya pradesh", "indore", "bhopal", " mp ")):
        state = "Madhya Pradesh"
    elif any(k in lower for k in ("all india", "central", "anywhere")):
        state = "All India"
    elif has_profile_city:
        state = "Madhya Pradesh"

    treatment_slug = _match_treatment_slug(combined_text) if _has_explicit_treatment(combined_text) else None
    specialty = _detect_specialty(current_message) or _detect_specialty(combined_text)

    # Recover persisted context for follow-ups referencing ongoing task ("other hospital", "same", "what about")
    curr_low = current_message.lower()
    if any(k in curr_low for k in ("other hospital", "another hospital", "that hospital", "same treatment", "same specialty")):
        hc = db.query(HealthcareContext).filter(HealthcareContext.user_id == user.id).first()
        if hc:
            if not city and hc.city:
                city = hc.city
            if not specialty and hc.specialty:
                specialty = hc.specialty
            if not treatment_slug and hc.treatment:
                treatment_slug = hc.treatment

    hospital_type: str | None = None
    if any(k in lower for k in ("government", "govt", "public", "budget")):
        hospital_type = "government"
    elif any(k in lower for k in ("private", "corporate")):
        hospital_type = "private"

    nums = re.findall(r"\d{3,7}", combined_text.replace(",", ""))
    quoted_amount = float(nums[0]) if nums else None

    age: int | None = None
    age_match = re.search(r"\b(\d{2})\s*(?:years?|yrs?|y/o)\b", lower)
    if age_match:
        age = int(age_match.group(1))
    elif any(k in lower for k in ("senior", "70+", "above 70", "elderly")):
        age = 70

    ration_card_category: str | None = None
    if any(k in lower for k in ("bpl", "below poverty")):
        ration_card_category = "BPL"
    elif any(k in lower for k in ("antyodaya", "aay")):
        ration_card_category = "AAY"
    elif "apl" in lower:
        ration_card_category = "APL"

    return {
        "city": city,
        "state": state,
        "treatment_slug": treatment_slug,
        "specialty": specialty,
        "hospital_type": hospital_type,
        "quoted_amount": quoted_amount,
        "age": age,
        "ration_card_category": ration_card_category,
    }


def _needs_clarification(session: AgentSession, current_message: str, db: Session, user: User) -> tuple[str, list[str]] | None:
    """Ask intelligent follow-up questions before executing workflows."""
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
    user_msgs = [m.content for m in history if m.role == "user"]
    if not user_msgs or user_msgs[-1] != current_message:
        user_msgs.append(current_message)
    combined_user_text = " ".join(user_msgs)
    curr_lower = current_message.lower()
    is_switch = any(k in curr_lower for k in ("instead", "actually", "switch", "rather"))
    lower = curr_lower if is_switch else combined_user_text.lower()

    ctx = _extract_conversation_context(combined_user_text, current_message, user, db)
    has_city = ctx["city"] is not None
    has_treatment = ctx["treatment_slug"] is not None

    # 0a. Blood Bank & Donor Assistance clarification (skip symptom flow; ask city/hospital only if missing)
    blood_bg = parse_blood_group(combined_user_text)
    blood_comp = parse_blood_component(combined_user_text)
    blood_loc = parse_blood_location(combined_user_text)
    is_lab_blood = any(k in lower for k in ("blood report", "blood reports", "blood test", "blood tests", "blood sugar", "blood pressure", "blood count"))
    is_blood_req = (not is_lab_blood) and bool(
        blood_bg
        or blood_comp
        or any(k in lower for k in ("blood bank", "blood donor", "need blood", "needs blood", "blood request", "khoon", "rakht", "rakt", "platelets", "plasma", "prbc", "raktkosh", "blood urgently", "donor"))
        or ("blood" in lower and not any(k in lower for k in ("report", "test", "sugar", "pressure", "hemoglobin", "wbc")))
    )
    if is_blood_req and not is_switch:
        sub = classify_blood_subintent(combined_user_text)
        if sub == "blood_request_tracking":
            return None
        if not blood_loc["city"] and not blood_loc["pin_code"] and not blood_loc["hospital_hint"] and not has_city:
            bg_txt = f" ({blood_bg})" if blood_bg else ""
            return (
                f"Which city or hospital do you need blood assistance in{bg_txt} — Indore, Bhopal, or another city?",
                ["Indore", "Bhopal", "AIIMS Bhopal"],
            )
        return None

    # 0. Progressive Scheme Discovery
    if any(k in lower for k in ("scheme", "yojana", "ayushman", "pmjay", "pm-jay", "niramayam", "government health", "financial help", "subsid")) and not is_switch:
        has_support = any(k in lower for k in ("insurance", "financial", "free", "subsid", "eligib", "ayushman", "niramayam", "pmjay", "check", "government healthcare"))
        if not has_support:
            return (
                "Of course! I'd be happy to help you find healthcare schemes and benefits. What kind of support are you looking for?",
                [
                    "Government health insurance schemes",
                    "Financial assistance for treatment",
                    "Free or subsidised healthcare",
                    "Check eligibility for schemes",
                ],
            )
        has_state = ctx["state"] is not None or "state" in lower
        if not has_state:
            return (
                "Which state are you applying from?",
                ["Madhya Pradesh", "All India"],
            )
        if any(k in lower for k in ("surgery", "operation", "procedure")) and not has_treatment and "general treatment" not in lower:
            return (
                "What surgery or treatment are you looking for?",
                ["Heart surgery", "Knee replacement", "Cataract surgery", "General treatment"],
            )
        if "eligib" in lower and ctx["age"] is None and ctx["ration_card_category"] is None and not any(k in lower for k in ("skip", "not sure", "no card")):
            return (
                "To check eligibility more accurately, do you have a ration card category (e.g. BPL / AAY) or is the patient 70+ years old?",
                ["BPL card", "Senior citizen (70+)", "Not sure / Skip"],
            )
        return None

    # 1. Document upload invitation (user mentions having/receiving a report/bill/prescription without lab values or library query)
    if (
        any(k in curr_lower for k in ("received my", "got my", "have a blood", "have my report", "have a report", "have a prescription", "have a discharge"))
        and not any(k in curr_lower for k in ("previous", "uploaded", "compare", "last two"))
        and ":" not in current_message
    ):
        return (
            "I can read and explain your medical document in plain language. Please attach the PDF or photo using the paperclip button below, or tell me if you want me to check a report you already uploaded.",
            ["Check my previous uploaded reports", "Compare my last two blood reports"],
        )

    # 2. Bill verification missing treatment/procedure or quoted amount
    if any(k in lower for k in ("charged me", "hospital bill", "invoice", "check my bill")) and not any(k in curr_lower for k in ("previous", "uploaded")):
        if not has_treatment and ctx["specialty"] is None:
            return (
                "I can compare your hospital bill against TRACE's city benchmarks. Which treatment or procedure was this bill for?",
                ["Knee replacement", "Cataract surgery", "Angioplasty", "Normal delivery"],
            )
        if ctx["quoted_amount"] is None:
            return (
                "What total amount (in ₹) was charged on the hospital bill? You can also upload the bill using the paperclip button.",
                ["₹50,000", "₹1,20,000", "₹2,50,000"],
            )

    # 3. Cost estimation missing treatment or city
    if re.search(r"\b(cost|price|estimate|how much|kitna|kitne|kharcha|rate)\b", lower) and not any(k in lower for k in ("scheme", "bill")):
        if not has_treatment and ctx["specialty"] is None:
            return (
                "Which treatment or procedure would you like a cost estimate for?",
                ["Knee replacement", "Cataract surgery", "Angioplasty", "MRI scan"],
            )
        if not has_city:
            return (
                "Which city should I estimate the cost for — Indore or Bhopal?",
                ["Indore", "Bhopal"],
            )
        return None

    # 4. Symptom guidance follow-up on initial short symptom report (ask duration/severity once)
    user_turns = [m for m in history if m.role == "user"]
    is_symptom = any(k in curr_lower for k in ("headache", "fever", "cough", "dizzy", "stomach pain", "experiencing", "having pain"))
    if is_symptom and len(user_turns) <= 1 and not any(k in curr_lower for k in ("mild", "moderate", "severe", "day", "week", "today", "hour")):
        return (
            "I can share general guidance and help you find the right specialist. How long have you had this, and would you describe it as mild, moderate, or severe?",
            ["Started today • Mild", "2–3 days • Moderate", "Over a week • Severe"],
        )

    # 5. Hospital / doctor discovery without city or specialty/type (skip for bill verification)
    is_bill_query = any(k in lower for k in ("charged me", "hospital bill", "invoice", "check my bill"))
    if not is_bill_query and any(k in lower for k in ("doctor", "cardiologist", "orthopedic", "specialist", "hospital", "clinic", "aspatal")):
        if not has_city:
            return (
                "Which city are you looking for care in — Indore or Bhopal? You can also mention any hospital or budget preference.",
                ["Indore", "Bhopal"],
            )
        if (
            not is_switch
            and ctx["specialty"] is None
            and not has_treatment
            and ctx["hospital_type"] is None
            and not any(k in lower for k in ("any", "all", "sasta", "sasti", "affordable", "achha", "best"))
        ):
            return (
                f"Are you looking for a specific specialty or hospital type (government or private) in {ctx['city']}?",
                ["Cardiology", "Orthopedics", "Government / Budget", "Private / All"],
            )

    # Care Plan follow-up if treatment/goal is missing
    if re.search(r"\b(care plan|create.*plan|treatment plan)\b", lower) and not has_treatment and ctx["specialty"] is None:
        return (
            "Which treatment or health goal should I create this Care Plan for?",
            ["Knee replacement in Indore", "Cataract surgery in Bhopal", "Diabetes annual care"],
        )

    # 6. Broad care-organization request
    is_broad_organize = any(k in lower for k in ("organize", "coordinate", "plan my", "help me", "father", "mother", "family"))
    if not is_broad_organize:
        return None

    if not has_treatment and ctx["specialty"] is None:
        return (
            "I can help coordinate that. What treatment or procedure is needed (for example: knee replacement, cataract surgery, or a specialist consultation), and which city — Indore or Bhopal?",
            ["Knee replacement in Indore", "Cataract surgery in Bhopal", "Specialist consultation in Indore"],
        )

    if not has_city:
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
            elif "triage" in res:
                cards.append({
                    "type": "triage",
                    "specialty_label": res.get("specialty_label"),
                    "guidance": res.get("guidance"),
                    "emergency": res.get("emergency"),
                })
                parts.append(str(res.get("guidance") or ""))
            elif "comparison" in res:
                cards.append({
                    "type": "comparison",
                    "city": res.get("city"),
                    "treatment_name": res.get("treatment_name"),
                    "rows": res.get("rows") or [],
                })
                parts.append(f"Here is a side-by-side comparison for {res.get('treatment_name')} in {res.get('city')}.")
            elif "blood_banks_result" in res:
                banks = res.get("blood_banks") or []
                cards.append({
                    "type": "blood_banks",
                    "city": res.get("city"),
                    "blood_group": res.get("blood_group"),
                    "component": res.get("component"),
                    "donor_count": res.get("donor_count", 0),
                    "blood_banks": banks,
                    "safety_note": res.get("safety_note"),
                })
                parts.append(f"I found {len(banks)} blood centres in {res.get('city')} (please confirm live stock by phone directly).")
            elif "blood_requests_result" in res:
                reqs = res.get("requests") or []
                cards.append({"type": "blood_requests", "requests": reqs})
                if reqs:
                    latest = reqs[0]
                    parts.append(f"Your latest blood request (#{latest['id']} for {latest['blood_group']} in {latest['city']}) is currently: {latest['status'].replace('_', ' ')}.")
                else:
                    parts.append("You don't have any blood assistance requests yet.")
            elif "phr_summary" in res:
                if res.get("blocked"):
                    parts.append(str(res.get("message") or "Access to this family member's records is paused."))
                else:
                    docs = res.get("documents") or []
                    hist = res.get("history") or []
                    appts = res.get("appointments") or []
                    cards.append({
                        "type": "phr_summary",
                        "profile_name": res.get("profile_name"),
                        "relation": res.get("relation"),
                        "documents": docs,
                        "history": hist,
                        "appointments": appts,
                    })
                    parts.append(
                        f"I checked {res.get('profile_name')}'s health records ({res.get('relation')}): {len(docs)} documents, {len(hist)} history entries, and {len(appts)} appointments."
                    )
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

    qi = interpret_query(user_message, db, surface="ai_coordinator", log_telemetry=True)

    history = (
        db.query(AgentMessage)
        .filter(AgentMessage.session_id == session.id, AgentMessage.role == "user")
        .order_by(AgentMessage.id.asc())
        .all()
    )
    ctx = _extract_conversation_context(" ".join(m.content for m in history), user_message, user, db)
    curr_lower = user_message.lower()
    is_switch = any(k in curr_lower for k in ("instead", "actually", "switch", "rather"))
    prov: dict[str, str] = {}
    updates: dict[str, Any] = {"conversation_id": session.id, "user_objective": user_message[:380]}
    if ctx["city"]:
        updates["city"] = ctx["city"]
        prov["city"] = "user_provided"
    if ctx["specialty"]:
        updates["specialty"] = ctx["specialty"]
        prov["specialty"] = "user_provided"
    if ctx["treatment_slug"]:
        updates["treatment"] = ctx["treatment_slug"]
        prov["treatment"] = "user_provided"
    if prov:
        updates["provenance"] = prov

    clarification = _needs_clarification(session, user_message, db, user)
    if clarification is not None:
        question, quick_replies = clarification
        upsert_healthcare_context(db, user.id, {**updates, "workflow_stage": "clarifying"}, switch_task=is_switch)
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

    if (
        session.surface == "patient"
        and qi["recognized"]
        and qi["confidence"] >= 0.24
        and qi["intent"] in ("insurance", "prescription", "preventive")
        and not any(k in user_message.lower() for k in ("hospital", "scheme", "cost", "estimate", "bill", "uploaded", "previous", "day", "week", "mild", "moderate", "severe"))
    ):
        if qi["intent"] == "insurance":
            reply = (
                "Cashless claims settle directly between the hospital and insurer (within policy room-rent and co-payment limits), "
                "while reimbursement requires submitting itemised bills, discharge summary, and prescriptions after discharge. "
                + (qi["honest_gap_note"] or "")
            )
            qrs = ["Find hospitals in Indore", "Check my previous uploaded document"]
        elif qi["intent"] == "prescription":
            reply = (
                "Common prescription abbreviations: OD = once daily, BD = twice daily, TDS = three times daily, SOS = as needed. "
                "You can attach a photo or PDF of your prescription using the paperclip button so I can extract and explain it. "
                + (qi["honest_gap_note"] or "")
            )
            qrs = ["Check my previous uploaded prescription", "Find a specialist in Indore"]
        else:
            reply = (
                "For preventive care, common annual checkup discussions with a clinician include blood pressure, fasting blood sugar / HbA1c, lipid profile, and age-appropriate screenings. "
                + (qi["safety_note"] or "")
            )
            qrs = ["Create a preventive Care Plan", "Find hospitals in Indore"]
        db.add(
            AgentMessage(
                session_id=session.id,
                user_id=user.id,
                role="assistant",
                content=reply,
                cards=[],
                quick_replies=qrs,
            )
        )
        db.commit()
        return {"clarification": True, "task": None}

    history_msgs = (
        db.query(AgentMessage)
        .filter(AgentMessage.session_id == session.id, AgentMessage.role == "user")
        .order_by(AgentMessage.id.asc())
        .all()
    )
    if is_switch:
        extra = []
        if ctx["city"] and ctx["city"].lower() not in curr_lower:
            extra.append(ctx["city"])
        if ctx["specialty"] and not _detect_specialty(user_message):
            extra.append(ctx["specialty"])
        elif ctx["treatment_slug"] and not _has_explicit_treatment(user_message):
            extra.append(ctx["treatment_slug"].replace("_", " "))
        objective = f"{user_message} ({', '.join(extra)})" if extra else user_message
    else:
        objective = " — ".join(m.content for m in history_msgs[-4:]) if len(history_msgs) > 1 else user_message
    task = start_agent_task(session, objective, db, user)
    upsert_healthcare_context(
        db,
        user.id,
        {**updates, "task_id": task.id, "intent": task.intent, "workflow_stage": task.status.lower()},
        switch_task=is_switch,
    )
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

    # Family PHR & Appointment coordination moved above document_library_query

    # Patient surface intents
    # Blood Bank & Donor Assistance coordination (prioritized before PHR/symptom flows)
    blood_bg = parse_blood_group(objective)
    blood_comp = parse_blood_component(objective)
    blood_loc = parse_blood_location(objective)
    is_lab_blood_plan = any(k in lower for k in ("blood report", "blood reports", "blood test", "blood tests", "blood sugar", "blood pressure", "blood count"))
    if (not is_lab_blood_plan) and (
        blood_bg
        or blood_comp
        or any(k in lower for k in ("blood bank", "blood donor", "need blood", "needs blood", "blood request", "khoon", "rakht", "rakt", "platelets", "plasma", "prbc", "raktkosh", "blood urgently", "donor"))
        or ("blood" in lower and not any(k in lower for k in ("report", "test", "sugar", "pressure", "hemoglobin", "wbc")))
    ):
        sub = classify_blood_subintent(objective)
        if sub == "blood_request_tracking":
            return "blood_assistance", [
                {
                    "description": "Retrieve your blood assistance requests",
                    "tool_name": "get_blood_requests",
                    "parameters": {"limit": 5},
                }
            ]
        target_city = blood_loc["city"] or city
        steps: list[dict[str, Any]] = [
            {
                "description": f"Search blood centres in {target_city}",
                "tool_name": "search_blood_banks",
                "parameters": {
                    "city": target_city,
                    "pin_code": blood_loc["pin_code"],
                    "query": blood_loc["hospital_hint"] or objective,
                    "blood_group": blood_bg,
                    "component": blood_comp or "whole_blood",
                },
            }
        ]
        if any(k in lower for k in ("prepare a request", "create request", "submit request", "initiate", "request for", "send donor", "contact donor")) or (sub in ("blood_request_creation", "urgent_blood_assistance") and "father" in lower):
            steps.append({
                "description": f"Prepare blood assistance request ({blood_bg or 'O+'} in {target_city})",
                "tool_name": "create_blood_request",
                "parameters": {
                    "blood_group": blood_bg or "O+",
                    "component": blood_comp or "whole_blood",
                    "city": target_city,
                    "hospital_name": blood_loc["hospital_hint"] or "",
                    "urgency": "emergency" if blood_loc["urgent"] else "urgent",
                    "notes": "Prepared via TRACE AI Coordinator",
                },
            })
        return "blood_assistance", steps

    # Family PHR & Appointment coordination (e.g. "My father needs to visit a cardiologist. His previous reports are with me")
    if (
        any(k in lower for k in ("appointment", "book ", "schedule a", "reschedule", "mother's", "father's", "my father", "my mother", "my medical documents", "my records", "phr"))
        and not any(k in lower for k in ("organize", "coordinate", "journey", "care plan"))
    ):
        rel_hint = "self"
        for rel_kw in ("father", "papa", "mother", "mummy", "spouse", "wife", "husband", "child", "son", "daughter"):
            if rel_kw in lower:
                rel_hint = rel_kw
                break
        sp = _detect_specialty(objective)
        steps: list[dict[str, Any]] = [
            {
                "description": f"Retrieve authorized health records for {rel_hint}",
                "tool_name": "get_family_phr_summary",
                "parameters": {"relation_hint": rel_hint},
            }
        ]
        if sp or any(k in lower for k in ("visit", "book", "appointment", "doctor", "cardiologist", "orthopedic")):
            sp_final = sp or "general_medicine"
            fac = db.query(Facility).filter(Facility.city == city).order_by(Facility.id.asc()).first()
            steps.append({
                "description": f"Find matching {sp_final.replace('_', ' ')} hospitals in {city}",
                "tool_name": "search_hospitals",
                "parameters": {"city": city, "specialty": sp_final, "limit": 3},
            })
            if any(k in lower for k in ("visit", "book", "request appointment", "schedule")):
                steps.append({
                    "description": f"Request {sp_final.replace('_', ' ')} appointment at {fac.name if fac else 'selected hospital'}",
                    "tool_name": "request_appointment",
                    "parameters": {
                        "hospital_id": fac.id if fac else None,
                        "hospital_name": fac.name if fac else f"Hospital in {city}",
                        "doctor_name": f"{sp_final.replace('_', ' ').title()} Specialist",
                        "specialty": sp_final,
                        "notes": "Prepared via TRACE AI Coordinator",
                    },
                })
        return "phr_and_appointment_workflow", steps

    if (
        any(k in lower for k in ("discharge summary", "my prescription", "previous prescription", "uploaded document", "document library", "last two", "previous report", "my report", "previous medical"))
        or ("my hospital bill" in lower and not re.search(r"\d{3,7}", lower.replace(",", "")))
    ):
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

    if any(k in lower for k in ("scheme", "ayushman", "pmjay", "pm-jay", "niramayam", "benefit", "yojana", "financial help", "subsid")):
        ctx = _extract_conversation_context(objective, objective, user, db)
        scheme_params: dict[str, Any] = {"state": ctx["state"] or "Madhya Pradesh"}
        if ctx["age"] is not None:
            scheme_params["age"] = ctx["age"]
        if ctx["ration_card_category"] is not None:
            scheme_params["ration_card_category"] = ctx["ration_card_category"]
        return "scheme_check", [
            {
                "description": "Run deterministic SchemeMatch eligibility check",
                "tool_name": "evaluate_schemes",
                "parameters": scheme_params,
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

    if re.search(r"\b(care plan|create.*plan|treatment plan|budget)\b", lower):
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

    if re.search(r"\b(cost|price|estimate|how much|kitna|kitne|kharcha|rate)\b", lower):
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

    if any(k in lower for k in ("compare hospital", "compare facilities", "side by side", "side-by-side")):
        slug = _match_treatment_slug(objective)
        return "hospital_comparison", [
            {
                "description": f"Compare hospitals for {slug.replace('_', ' ')} in {city}",
                "tool_name": "compare_hospitals",
                "parameters": {"treatment_id": slug, "city": city, "room_class": "semi_private", "limit": 3},
            }
        ]

    if any(k in lower for k in ("headache", "fever", "cough", "dizzy", "stomach", "experiencing", "symptom", "pain")):
        sp = _detect_specialty(objective) or ai.predict_specialty(objective).get("specialty") or "general_medicine"
        return "symptom_guidance", [
            {
                "description": "Screen symptoms and provide non-diagnostic guidance",
                "tool_name": "triage_symptom",
                "parameters": {"query": objective, "lang": "en"},
            },
            {
                "description": f"Find {sp.replace('_', ' ')} hospitals in {city}",
                "tool_name": "search_hospitals",
                "parameters": {"city": city, "specialty": sp, "limit": 3},
            },
        ]

    # Default discovery / triage-backed hospital search
    ctx = _extract_conversation_context(objective, objective, user, db)
    sp = ctx["specialty"] or ai.predict_specialty(objective).get("specialty") or "general_medicine"
    hosp_params: dict[str, Any] = {"city": city, "specialty": sp, "limit": 3}
    if ctx["hospital_type"]:
        hosp_params["hospital_type"] = ctx["hospital_type"]
    return "discovery", [
        {
            "description": f"Find {sp.replace('_', ' ')} hospitals in {city}",
            "tool_name": "search_hospitals",
            "parameters": hosp_params,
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
