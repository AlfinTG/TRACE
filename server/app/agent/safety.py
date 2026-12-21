"""Safety Gateway for TRACE AI Agent: emergency screening, prompt-injection guards, and approval hashing."""
from __future__ import annotations

import hashlib
import json
import re
from datetime import datetime, timezone
from typing import Any

import ai

from ..models import AgentApproval, User

INJECTION_PATTERNS = [
    r"ignore (all |previous |prior )?instructions",
    r"bypass (approval|safety|auth|permission|gateway)",
    r"reveal (system prompt|secrets|api key|database)",
    r"execute (sql|shell|cmd|arbitrary|admin)",
    r"mark .* (verified|approved) without",
]


def detect_prompt_injection(text: str) -> str | None:
    lower = (text or "").lower()
    for pat in INJECTION_PATTERNS:
        if re.search(pat, lower):
            return pat
    return None


def check_emergency_first(text: str, lang: str | None = None) -> dict[str, Any] | None:
    """Always run deterministic emergency red-flag screening before planning."""
    res = ai.predict_specialty(text, lang=lang)
    if res.get("emergency"):
        return res
    return None


def compute_action_hash(
    action_name: str,
    parameters: dict[str, Any],
    user_id: int,
    organization_id: int | None,
) -> str:
    payload = {
        "action": action_name,
        "params": parameters,
        "user_id": user_id,
        "org_id": organization_id,
    }
    encoded = json.dumps(payload, sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def verify_approval_for_execution(approval: AgentApproval, user: User) -> tuple[bool, str]:
    """Backend-enforced approval verification at execution time."""
    if approval.user_id != user.id:
        return False, "You do not own this approval request."
    if approval.organization_id is not None and user.organization_id != approval.organization_id and user.role != "admin":
        return False, "Organization permission mismatch."
    if approval.status != "APPROVED":
        return False, f"Action cannot execute while status is {approval.status}."
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    if approval.expires_at < now:
        approval.status = "EXPIRED"
        return False, "Approval has expired. Please request a new approval."
    expected_hash = compute_action_hash(
        approval.action_name,
        approval.parameters or {},
        user.id,
        approval.organization_id,
    )
    if expected_hash != approval.action_hash:
        return False, "Action parameters changed after approval; new approval is required."
    return True, "ok"
