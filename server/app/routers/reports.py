"""Report reader routes. Works on pasted text of synthetic lab reports."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

import ai

from ..rate_limit import rate_limit

router = APIRouter(prefix="/api/reports", tags=["reports"])


class ReportIn(BaseModel):
    text: str = Field(min_length=5, max_length=12000)


@router.get("/samples")
def samples():
    return {
        "samples": ai.SAMPLE_REPORTS,
        "note": "All three reports are synthetic samples written for demos. They do not belong to any person.",
        "disclaimer": ai.report_reader.DISCLAIMER_EN,
        "disclaimer_hi": ai.report_reader.DISCLAIMER_HI,
    }


@router.post("/summarize", dependencies=[Depends(rate_limit("reports_read", 30, 60))])
def summarize(payload: ReportIn):
    try:
        return ai.summarize_report(payload.text)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))


@router.post("/read", dependencies=[Depends(rate_limit("reports_read", 30, 60))])
def read_report(payload: ReportIn):
    try:
        return ai.summarize_report(payload.text)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
