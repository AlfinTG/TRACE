"""Build a simple .ics calendar for a care plan."""
from __future__ import annotations

from datetime import date, datetime, timezone


def _escape(text: str) -> str:
    return (text or "").replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


def build_plan_ics(plan) -> str:
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//TRACE//Care Plan//EN",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        f"X-WR-CALNAME:{_escape('TRACE care plan: ' + plan.title)}",
    ]
    events = []
    if plan.target_date:
        events.append(
            (
                plan.target_date,
                f"Target date: {plan.title}",
                f"TRACE care plan for {plan.patient_relation}. Treatment: {plan.treatment_slug}. Budget: Rs {plan.budget}.",
            )
        )
    for item in plan.items:
        if item.due_date:
            kind = item.kind.replace("_", " ").title()
            events.append(
                (
                    item.due_date,
                    f"{kind}: {item.title}",
                    f"TRACE care plan: {plan.title}. Planned amount: Rs {item.planned_amount}.",
                )
            )
    for when, summary, description in events:
        day = when.strftime("%Y%m%d")
        uid = f"trace-plan-{plan.id}-{day}-{abs(hash(summary)) % 100000}@trace.demo"
        lines += [
            "BEGIN:VEVENT",
            f"UID:{uid}",
            f"DTSTAMP:{stamp}",
            f"DTSTART;VALUE=DATE:{day}",
            f"DTEND;VALUE=DATE:{day}",
            f"SUMMARY:{_escape(summary)}",
            f"DESCRIPTION:{_escape(description)}",
            "END:VEVENT",
        ]
    lines.append("END:VCALENDAR")
    return "\r\n".join(lines) + "\r\n"
