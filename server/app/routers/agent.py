"""TRACE AI Agent API routes: orchestrator, approvals, task tracking, and provider workflows."""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..agent.orchestrator import _build_conversational_outcome, _execute_step, _log_event, approve_and_execute, handle_conversational_turn
from ..database import get_db
from ..models import (
    AgentActivityLog,
    AgentApproval,
    AgentMessage,
    AgentSession,
    AgentTask,
    AgentTaskStep,
    ProviderEnquiry,
    ProviderOrganization,
    User,
)
from ..rate_limit import rate_limit
from ..security import require_staff_or_admin, require_user

router = APIRouter(prefix="/api/agent", tags=["agent"])


class SessionIn(BaseModel):
    surface: str = "patient"  # patient | provider


class MessageIn(BaseModel):
    session_id: int | None = None
    surface: str = "patient"
    message: str = Field(min_length=2, max_length=2000)


class EnquiryIn(BaseModel):
    patient_name: str = Field(min_length=2, max_length=120)
    category: str = Field(default="cost_enquiry", max_length=60)
    summary: str = Field(min_length=5, max_length=1500)


def require_agent_entitlement(user: User = Depends(require_user)) -> User:
    if user.role in ("staff", "admin") or getattr(user, "subscription_tier", "free") == "premium":
        return user
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="AI Coordinator requires a TRACE Premium subscription. Guided Assistant remains free.",
    )


def _serialize_step(s: AgentTaskStep) -> dict:
    return {
        "id": s.id,
        "step_order": s.step_order,
        "description": s.description,
        "tool_name": s.tool_name,
        "parameters": s.parameters,
        "depends_on_step_id": s.depends_on_step_id,
        "expected_output": getattr(s, "expected_output", "") or "",
        "requires_approval": s.requires_approval,
        "status": s.status,
        "result_summary": s.result_summary,
        "error_detail": s.error_detail,
        "executed_at": s.executed_at.isoformat() if s.executed_at else None,
    }


def _serialize_approval(a: AgentApproval) -> dict:
    return {
        "id": a.id,
        "task_id": a.task_id,
        "step_id": a.step_id,
        "action_name": a.action_name,
        "action_summary": a.action_summary,
        "parameters": a.parameters,
        "status": a.status,
        "created_at": a.created_at.isoformat() if a.created_at else None,
        "expires_at": a.expires_at.isoformat() if a.expires_at else None,
        "decided_at": a.decided_at.isoformat() if a.decided_at else None,
    }


def _serialize_task(t: AgentTask) -> dict:
    steps = sorted(t.steps, key=lambda x: x.step_order)
    return {
        "id": t.id,
        "session_id": t.session_id,
        "objective": t.objective,
        "intent": t.intent,
        "status": t.status,
        "final_response": t.final_response,
        "completed_steps": sum(1 for s in steps if s.status == "COMPLETED"),
        "total_steps": len(steps),
        "steps": [_serialize_step(s) for s in steps],
        "approvals": [_serialize_approval(a) for a in sorted(t.approvals, key=lambda x: x.id)],
        "created_at": t.created_at.isoformat() if t.created_at else None,
        "updated_at": t.updated_at.isoformat() if t.updated_at else None,
    }


@router.post("/sessions", status_code=status.HTTP_201_CREATED)
def create_session(payload: SessionIn, db: Session = Depends(get_db), user: User = Depends(require_agent_entitlement)):
    surface = payload.surface.strip().lower()
    if surface not in ("patient", "provider"):
        raise HTTPException(status_code=422, detail="Invalid surface.")
    if surface == "provider" and user.role not in ("staff", "admin"):
        raise HTTPException(status_code=403, detail="Staff or admin role required for provider agent.")
    sess = AgentSession(
        user_id=user.id,
        role=user.role,
        organization_id=user.organization_id if surface == "provider" else None,
        surface=surface,
    )
    db.add(sess)
    db.commit()
    db.refresh(sess)
    return {"session": {"id": sess.id, "surface": sess.surface, "role": sess.role, "organization_id": sess.organization_id}}


def _serialize_messages(session_id: int, db: Session) -> list[dict]:
    msgs = list(
        db.scalars(
            select(AgentMessage)
            .where(AgentMessage.session_id == session_id)
            .order_by(AgentMessage.id.asc())
        )
    )
    out = []
    for m in msgs:
        cards = []
        for c in (m.cards or []):
            if c.get("type") == "approval" and c.get("approval_id"):
                ap = db.get(AgentApproval, c["approval_id"])
                c_copy = dict(c)
                if ap:
                    c_copy["status"] = ap.status
                cards.append(c_copy)
            else:
                cards.append(c)
        out.append(
            {
                "id": m.id,
                "role": m.role,
                "content": m.content,
                "cards": cards,
                "quick_replies": m.quick_replies or [],
                "created_at": m.created_at.isoformat() if m.created_at else None,
            }
        )
    return out


@router.get("/sessions/latest")
def get_latest_session(
    surface: str = "patient",
    db: Session = Depends(get_db),
    user: User = Depends(require_agent_entitlement),
):
    sess = db.scalar(
        select(AgentSession)
        .where(
            AgentSession.user_id == user.id,
            AgentSession.surface == surface,
            AgentSession.status == "active",
        )
        .order_by(AgentSession.id.desc())
    )
    if sess is None:
        return {"session_id": None, "messages": []}
    return {"session_id": sess.id, "messages": _serialize_messages(sess.id, db)}


@router.post("/sessions/{session_id}/close")
def close_session(
    session_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_agent_entitlement),
):
    sess = db.get(AgentSession, session_id)
    if sess is None or sess.user_id != user.id:
        raise HTTPException(status_code=404, detail="Session not found.")
    sess.status = "closed"
    db.commit()
    return {"closed": True}


@router.post("/message", status_code=status.HTTP_201_CREATED, dependencies=[Depends(rate_limit("agent_msg", 30, 60))])
def send_message(payload: MessageIn, db: Session = Depends(get_db), user: User = Depends(require_agent_entitlement)):
    surface = payload.surface.strip().lower()
    if surface not in ("patient", "provider"):
        raise HTTPException(status_code=422, detail="Invalid surface.")
    if surface == "provider" and user.role not in ("staff", "admin"):
        raise HTTPException(status_code=403, detail="Staff or admin role required for provider agent.")

    sess: AgentSession | None = None
    if payload.session_id is not None:
        sess = db.get(AgentSession, payload.session_id)
        if sess is None or sess.user_id != user.id:
            raise HTTPException(status_code=404, detail="Agent session not found.")
        if sess.surface != surface:
            raise HTTPException(status_code=403, detail="Session surface mismatch.")
    else:
        sess = AgentSession(
            user_id=user.id,
            role=user.role,
            organization_id=user.organization_id if surface == "provider" else None,
            surface=surface,
        )
        db.add(sess)
        db.flush()

    turn = handle_conversational_turn(sess, payload.message.strip(), db, user)
    task = turn["task"]
    return {
        "session_id": sess.id,
        "clarification": turn["clarification"],
        "messages": _serialize_messages(sess.id, db),
        "task": _serialize_task(task) if task is not None else None,
    }


@router.get("/tasks")
def list_tasks(surface: str | None = None, db: Session = Depends(get_db), user: User = Depends(require_agent_entitlement)):
    rows = list(
        db.scalars(
            select(AgentTask).where(AgentTask.user_id == user.id).order_by(AgentTask.created_at.desc(), AgentTask.id.desc()).limit(30)
        )
    )
    if surface == "provider":
        rows = [t for t in rows if t.organization_id is not None]
    elif surface == "patient":
        rows = [t for t in rows if t.organization_id is None]
    return {"tasks": [_serialize_task(t) for t in rows]}


@router.get("/tasks/{task_id}")
def get_task(task_id: int, db: Session = Depends(get_db), user: User = Depends(require_agent_entitlement)):
    task = db.get(AgentTask, task_id)
    if task is None or task.user_id != user.id:
        raise HTTPException(status_code=404, detail="Task not found.")
    return {"task": _serialize_task(task)}


@router.post("/approvals/{approval_id}/approve")
def approve_action(approval_id: int, db: Session = Depends(get_db), user: User = Depends(require_agent_entitlement)):
    approval = db.get(AgentApproval, approval_id)
    if approval is None or approval.user_id != user.id:
        raise HTTPException(status_code=404, detail="Approval request not found.")
    if approval.status != "PENDING":
        raise HTTPException(status_code=409, detail=f"Approval is already {approval.status}.")
    approval.status = "APPROVED"
    approval.decided_at = datetime.now(timezone.utc).replace(tzinfo=None)
    db.flush()

    ok, detail, task = approve_and_execute(approval, db, user)
    if not ok:
        raise HTTPException(status_code=422, detail=detail)
    reply_text, cards = _build_conversational_outcome(task)
    # Only include newly created record cards in the confirmation message
    created_cards = [c for c in cards if c.get("type") == "created_record"]
    db.add(
        AgentMessage(
            session_id=task.session_id,
            user_id=user.id,
            role="assistant",
            content=reply_text if created_cards else "Done — your approved action has been saved.",
            task_id=task.id,
            cards=created_cards,
            quick_replies=[],
        )
    )
    db.commit()
    return {"executed": True, "task": _serialize_task(task), "messages": _serialize_messages(task.session_id, db)}


@router.post("/approvals/{approval_id}/reject")
def reject_action(approval_id: int, db: Session = Depends(get_db), user: User = Depends(require_agent_entitlement)):
    approval = db.get(AgentApproval, approval_id)
    if approval is None or approval.user_id != user.id:
        raise HTTPException(status_code=404, detail="Approval request not found.")
    if approval.status != "PENDING":
        raise HTTPException(status_code=409, detail=f"Approval is already {approval.status}.")

    approval.status = "REJECTED"
    approval.decided_at = datetime.now(timezone.utc).replace(tzinfo=None)
    step = db.get(AgentTaskStep, approval.step_id)
    if step:
        step.status = "CANCELLED"
    task = db.get(AgentTask, approval.task_id)
    if task:
        task.status = "CANCELLED"
        task.final_response = "Proposed action was rejected by the user and was not executed."
        _log_event(db, user, "approval_rejected", task.id, {"approval_id": approval.id})
        db.add(
            AgentMessage(
                session_id=task.session_id,
                user_id=user.id,
                role="assistant",
                content="Understood — I have cancelled that action and nothing was saved. Let me know if you'd like to explore other options.",
                task_id=task.id,
                cards=[],
                quick_replies=[],
            )
        )
    db.commit()
    if task:
        db.refresh(task)
    return {
        "rejected": True,
        "task": _serialize_task(task) if task else None,
        "messages": _serialize_messages(task.session_id, db) if task else [],
    }


@router.post("/tasks/{task_id}/cancel")
def cancel_task(task_id: int, db: Session = Depends(get_db), user: User = Depends(require_agent_entitlement)):
    task = db.get(AgentTask, task_id)
    if task is None or task.user_id != user.id:
        raise HTTPException(status_code=404, detail="Task not found.")
    for a in task.approvals:
        if a.status == "PENDING":
            a.status = "CANCELLED"
    for s in task.steps:
        if s.status in ("PENDING", "AWAITING_APPROVAL"):
            s.status = "CANCELLED"
    task.status = "CANCELLED"
    task.final_response = "Workflow cancelled by user."
    _log_event(db, user, "task_cancelled", task.id)
    db.commit()
    db.refresh(task)
    return {"task": _serialize_task(task)}


@router.post("/tasks/{task_id}/retry")
def retry_task(task_id: int, db: Session = Depends(get_db), user: User = Depends(require_agent_entitlement)):
    task = db.get(AgentTask, task_id)
    if task is None or task.user_id != user.id:
        raise HTTPException(status_code=404, detail="Task not found.")
    retried = 0
    for s in sorted(task.steps, key=lambda x: x.step_order):
        if s.status == "FAILED" and not s.requires_approval:
            _execute_step(s, db, user)
            retried += 1
    if all(s.status == "COMPLETED" for s in task.steps):
        task.status = "COMPLETED"
        task.final_response = "Retried step(s) completed."
    _log_event(db, user, "task_retried", task.id, {"retried": retried})
    db.commit()
    db.refresh(task)
    return {"retried": retried, "task": _serialize_task(task)}


@router.get("/activity")
def list_activity(db: Session = Depends(get_db), user: User = Depends(require_agent_entitlement)):
    rows = list(
        db.scalars(
            select(AgentActivityLog)
            .where(AgentActivityLog.user_id == user.id)
            .order_by(AgentActivityLog.created_at.desc(), AgentActivityLog.id.desc())
            .limit(40)
        )
    )
    return {
        "activity": [
            {
                "id": r.id,
                "task_id": r.task_id,
                "event_type": r.event_type,
                "event_meta": r.event_meta,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in rows
        ]
    }


# ---------------------------------------------------------------------------
# Provider Agent Operations (strictly organization-isolated)
# ---------------------------------------------------------------------------

@router.get("/provider/overview")
def provider_overview(db: Session = Depends(get_db), user: User = Depends(require_staff_or_admin)):
    if not user.organization_id:
        return {"organization": None, "enquiries_count": 0, "pending_enquiries": 0, "enquiries": []}
    org = db.get(ProviderOrganization, user.organization_id)
    enqs = list(
        db.scalars(
            select(ProviderEnquiry)
            .where(ProviderEnquiry.organization_id == user.organization_id)
            .order_by(ProviderEnquiry.created_at.desc())
        )
    )
    return {
        "organization": {"id": org.id, "name": org.name, "city": org.city} if org else None,
        "enquiries_count": len(enqs),
        "pending_enquiries": sum(1 for e in enqs if e.status == "pending"),
        "enquiries": [
            {
                "id": e.id,
                "patient_name": e.patient_name,
                "category": e.category,
                "summary": e.summary,
                "status": e.status,
                "draft_reply": e.draft_reply,
                "created_at": e.created_at.isoformat() if e.created_at else None,
            }
            for e in enqs
        ],
    }


@router.post("/provider/enquiries", status_code=status.HTTP_201_CREATED)
def create_provider_enquiry(
    payload: EnquiryIn,
    db: Session = Depends(get_db),
    user: User = Depends(require_staff_or_admin),
):
    if not user.organization_id:
        raise HTTPException(status_code=403, detail="User is not assigned to a provider organization.")
    enq = ProviderEnquiry(
        organization_id=user.organization_id,
        patient_name=payload.patient_name.strip(),
        category=payload.category.strip() or "cost_enquiry",
        summary=payload.summary.strip(),
        status="pending",
    )
    db.add(enq)
    db.commit()
    db.refresh(enq)
    return {
        "enquiry": {
            "id": enq.id,
            "patient_name": enq.patient_name,
            "category": enq.category,
            "summary": enq.summary,
            "status": enq.status,
        }
    }
