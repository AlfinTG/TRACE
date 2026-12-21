"""Bill Check route."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

import ai

from ..database import get_db
from ..models import BillCheckLog, User
from ..rate_limit import rate_limit
from ..security import get_current_user

router = APIRouter(prefix="/api", tags=["bill-check"])


class BillCheckIn(BaseModel):
    treatment_id: str
    city: str = "indore"
    hospital_type: str = "private"
    quoted_total: float = Field(gt=0)
    lines: list[Any] | None = None


@router.post("/bill-check", dependencies=[Depends(rate_limit("bill_check", 30, 60))])
def bill_check_route(payload: BillCheckIn, db: Session = Depends(get_db), user: User | None = Depends(get_current_user)):
    try:
        result = ai.bill_check(payload.treatment_id, payload.city, payload.hospital_type, payload.quoted_total, payload.lines)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    db.add(
        BillCheckLog(
            user_id=user.id if user else None,
            treatment_slug=result["treatment_id"],
            city=result["city"],
            hospital_type=result["hospital_type"],
            room_class="semi_private",
            quoted_total=result["quoted_total"],
            benchmark_low=result["benchmark_low"],
            benchmark_mid=result["benchmark_mid"],
            benchmark_high=result["benchmark_high"],
            verdict=result["verdict"],
            flags_count=result["flags_count"],
        )
    )
    db.commit()
    return result
