"""Audit trail helper for admin actions."""
from __future__ import annotations

from sqlalchemy.orm import Session

from .models import AuditLog, User


def log_action(
    db: Session,
    actor: User | None,
    action: str,
    entity: str = "",
    entity_id: str = "",
    detail: str = "",
    table: str = "",
    field: str = "",
    old_value: str = "",
    new_value: str = "",
) -> None:
    db.add(AuditLog(
        actor_user_id=actor.id if actor else None,
        actor_email=actor.email if actor else "",
        action=action,
        entity=entity,
        entity_id=str(entity_id) if entity_id is not None else "",
        table_name=table or entity,
        field=field,
        old_value=str(old_value) if old_value is not None else "",
        new_value=str(new_value) if new_value is not None else "",
        detail=detail,
    ))
    db.commit()
