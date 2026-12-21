"""TRACE Blood Bank Discovery, Blood Group/Component NLP, and Availability Verification Service."""
from __future__ import annotations

import math
import re
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import BloodAvailabilityRecord, BloodBank, Facility

SEEDED_BLOOD_BANKS: list[dict[str, Any]] = [
    {
        "name": "MY Hospital (Maharaja Yeshwantrao) Blood Bank",
        "city": "Indore",
        "area": "MYH Road, Chhawni",
        "pin_code": "452001",
        "address": "MY Hospital Campus, AB Road, Chhawni, Indore, MP 452001",
        "phone": "0731-2527301",
        "operating_hours": "24x7 (verify stock by phone)",
        "lat": 22.7128,
        "lon": 75.8772,
        "bank_type": "government",
        "license_number": "MP-IND-BB-01",
    },
    {
        "name": "Choithram Hospital & Research Centre Blood Bank",
        "city": "Indore",
        "area": "Manik Bagh",
        "pin_code": "452014",
        "address": "14 Manik Bagh Road, Indore, MP 452014",
        "phone": "0731-2362491",
        "operating_hours": "24x7 (verify stock by phone)",
        "lat": 22.6873,
        "lon": 75.8548,
        "bank_type": "trust",
        "license_number": "MP-IND-BB-02",
    },
    {
        "name": "Bombay Hospital Blood Centre, Indore",
        "city": "Indore",
        "area": "Vijay Nagar / IDA Scheme 94",
        "pin_code": "452010",
        "address": "Eastern Ring Road, Vijay Nagar, Indore, MP 452010",
        "phone": "0731-2558866",
        "operating_hours": "24x7 (verify stock by phone)",
        "lat": 22.7533,
        "lon": 75.9022,
        "bank_type": "private",
        "license_number": "MP-IND-BB-03",
    },
    {
        "name": "Indian Red Cross Society Blood Bank, Indore",
        "city": "Indore",
        "area": "Chhoti Gwaltoli",
        "pin_code": "452001",
        "address": "Red Cross Bhawan, Chhoti Gwaltoli, Indore, MP 452001",
        "phone": "0731-2528551",
        "operating_hours": "09:00 AM – 08:00 PM (verify emergency hours by phone)",
        "lat": 22.7165,
        "lon": 75.8691,
        "bank_type": "charitable",
        "license_number": "MP-IND-BB-04",
    },
    {
        "name": "AIIMS Bhopal Blood Centre (Transfusion Medicine)",
        "city": "Bhopal",
        "area": "Saket Nagar",
        "pin_code": "462020",
        "address": "AIIMS Campus, Saket Nagar, Bhopal, MP 462020",
        "phone": "0755-2672317",
        "operating_hours": "24x7 (verify stock by phone)",
        "lat": 23.2084,
        "lon": 77.4596,
        "bank_type": "government",
        "license_number": "MP-BPL-BB-01",
    },
    {
        "name": "Hamidia Hospital (GMC) Blood Bank",
        "city": "Bhopal",
        "area": "Royal Market",
        "pin_code": "462001",
        "address": "Gandhi Medical College & Hamidia Hospital, Royal Market, Bhopal, MP 462001",
        "phone": "0755-2540222",
        "operating_hours": "24x7 (verify stock by phone)",
        "lat": 23.2591,
        "lon": 77.3941,
        "bank_type": "government",
        "license_number": "MP-BPL-BB-02",
    },
    {
        "name": "Bansal Hospital Blood Bank, Bhopal",
        "city": "Bhopal",
        "area": "Shahpura",
        "pin_code": "462016",
        "address": "C-Sector, Shahpura, Bhopal, MP 462016",
        "phone": "0755-4086000",
        "operating_hours": "24x7 (verify stock by phone)",
        "lat": 23.2023,
        "lon": 77.4272,
        "bank_type": "private",
        "license_number": "MP-BPL-BB-03",
    },
    {
        "name": "AIIMS New Delhi Main Blood Bank",
        "city": "Delhi",
        "area": "Ansari Nagar",
        "pin_code": "110029",
        "address": "All India Institute of Medical Sciences, Ansari Nagar, New Delhi 110029",
        "phone": "011-26594438",
        "operating_hours": "24x7 (verify stock by phone)",
        "lat": 28.5672,
        "lon": 77.2100,
        "bank_type": "government",
        "license_number": "DL-DEL-BB-01",
    },
    {
        "name": "KEM Hospital Blood Centre, Mumbai",
        "city": "Mumbai",
        "area": "Parel",
        "pin_code": "400012",
        "address": "Acharya Donde Marg, Parel, Mumbai, MH 400012",
        "phone": "022-24107000",
        "operating_hours": "24x7 (verify stock by phone)",
        "lat": 19.0022,
        "lon": 72.8414,
        "bank_type": "government",
        "license_number": "MH-MUM-BB-01",
    },
]

SUPPORTED_BLOOD_GROUPS = ("A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-")


def seed_blood_banks(db: Session) -> int:
    existing = db.scalar(select(func.count(BloodBank.id))) or 0
    if existing > 0:
        return 0
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    count = 0
    for item in SEEDED_BLOOD_BANKS:
        fac = db.scalar(select(Facility).where(Facility.city == item["city"], Facility.name.ilike(f"%{item['name'].split()[0]}%")))
        bank = BloodBank(
            name=item["name"],
            city=item["city"],
            area=item["area"],
            pin_code=item["pin_code"],
            address=item["address"],
            phone=item["phone"],
            operating_hours=item["operating_hours"],
            lat=item["lat"],
            lon=item["lon"],
            facility_id=fac.id if fac else None,
            bank_type=item["bank_type"],
            license_number=item["license_number"],
            source_name="TRACE Verified Blood Centre Directory (confirm live stock by phone / e-RaktKosh)",
            verification_status="requires_confirmation",
            last_verified_at=now,
            is_active=True,
        )
        db.add(bank)
        db.flush()
        for bg in SUPPORTED_BLOOD_GROUPS:
            db.add(
                BloodAvailabilityRecord(
                    blood_bank_id=bank.id,
                    blood_group=bg,
                    component="whole_blood",
                    verification_status="requires_confirmation",
                    source_name="Directory listing only — e-RaktKosh live feed not linked",
                    units_note="Call blood centre to confirm live availability",
                    last_verified_at=now,
                )
            )
        count += 1
    db.commit()
    return count


def parse_blood_group(text: str) -> str | None:
    """Extract canonical blood group from EN/Hindi/Hinglish/spoken variants."""
    if not text:
        return None
    low = " ".join(text.lower().split())

    # Compact symbolic notation first: AB+, O-, B+ve, O-ve
    sym = re.search(r"\b(ab|a|b|o)\s*([+-])\s*(?:ve)?\b", low)
    if sym:
        return f"{sym.group(1).upper()}{sym.group(2)}"

    # Spoken / Hinglish / Hindi forms: "O negative", "O minus", "O nakaratmak", "B positive"
    patterns = (
        (r"\b(ab|a|b|o)\s*(?:negative|neg|minus|-ve|nakaratmak|नेगेटिव)\b", "-"),
        (r"\b(ab|a|b|o)\s*(?:positive|pos|plus|\+ve|sakaratmak|पॉजिटिव)\b", "+"),
        (r"(ओ)\s*(?:नेगेटिव|नकारात्मक)", "O-"),
        (r"(ओ)\s*(?:पॉजिटिव|सकारात्मक)", "O+"),
        (r"(एबी)\s*(?:नेगेटिव)", "AB-"),
        (r"(एबी)\s*(?:पॉजिटिव)", "AB+"),
        (r"(बी)\s*(?:नेगेटिव)", "B-"),
        (r"(बी)\s*(?:पॉजिटिव)", "B+"),
        (r"(ए)\s*(?:नेगेटिव)", "A-"),
        (r"(ए)\s*(?:पॉजिटिव)", "A+"),
    )
    for pat, sign in patterns:
        m = re.search(pat, low)
        if m:
            if sign in ("+", "-"):
                return f"{m.group(1).upper()}{sign}"
            return sign
    return None


def parse_blood_component(text: str) -> str | None:
    """Extract blood component without assuming components are interchangeable."""
    low = (text or "").lower()
    if any(k in low for k in ("platelet", "platelets", "rdp", "sdp", "प्लेटलेट")):
        return "platelets"
    if any(k in low for k in ("packed red", "prbc", "rbc", "red cell", "red blood cell")):
        return "prbc"
    if any(k in low for k in ("plasma", "ffp", "प्लाज्मा")):
        return "plasma"
    if any(k in low for k in ("whole blood", "पूरा खून")):
        return "whole_blood"
    return None


def parse_blood_location(text: str) -> dict[str, Any]:
    low = (text or "").lower()
    city = None
    for c_kw, c_name in (
        ("indore", "Indore"),
        ("इंदौर", "Indore"),
        ("bhopal", "Bhopal"),
        ("भोपाल", "Bhopal"),
        ("delhi", "Delhi"),
        ("mumbai", "Mumbai"),
        ("vijay nagar", "Indore"),
        ("mp nagar", "Bhopal"),
        ("aiims bhopal", "Bhopal"),
        ("my hospital", "Indore"),
        ("choithram", "Indore"),
        ("hamidia", "Bhopal"),
    ):
        if c_kw in low:
            city = c_name
            break

    pin_match = re.search(r"\b(\d{6})\b", text or "")
    pin_code = pin_match.group(1) if pin_match else None

    hospital_hint = None
    for h_kw in ("aiims bhopal", "my hospital", "choithram", "bombay hospital", "hamidia", "bansal"):
        if h_kw in low:
            hospital_hint = h_kw
            break

    urgent = any(k in low for k in ("urgent", "urgently", "emergency", "critical", "immediately", "abhi", "turant", "तुरंत", "आपात"))
    return {"city": city, "pin_code": pin_code, "hospital_hint": hospital_hint, "urgent": urgent}


def classify_blood_subintent(text: str) -> str:
    low = (text or "").lower()
    loc = parse_blood_location(text)
    if any(k in low for k in ("what happened to my blood request", "track blood request", "my blood request", "status of my blood")):
        return "blood_request_tracking"
    if any(k in low for k in ("register as donor", "become a donor", "donate blood", "donor registration", "blood donate")):
        return "donor_registration"
    if any(k in low for k in ("donor", "donors", "रक्तदाता")):
        return "donor_discovery"
    if any(k in low for k in ("create blood request", "submit blood request", "request blood", "need blood request")):
        return "blood_request_creation"
    if loc["urgent"]:
        return "urgent_blood_assistance"
    if loc["hospital_hint"]:
        return "blood_bank_location"
    if any(k in low for k in ("phone", "contact", "number", "call")):
        return "blood_bank_contact"
    if parse_blood_component(text):
        return "blood_component_search"
    if parse_blood_group(text):
        return "blood_group_search"
    if any(k in low for k in ("available", "availability", "stock")):
        return "blood_availability"
    return "blood_bank_discovery"


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return round(2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a)), 1)


def search_blood_banks_service(
    db: Session,
    city: str | None = None,
    pin_code: str | None = None,
    query: str | None = None,
    blood_group: str | None = None,
    component: str | None = None,
    lat: float | None = None,
    lon: float | None = None,
    limit: int = 6,
) -> dict[str, Any]:
    stmt = select(BloodBank).where(BloodBank.is_active == True)  # noqa: E712
    if city:
        stmt = stmt.where(func.lower(BloodBank.city) == city.strip().lower())
    if pin_code:
        stmt = stmt.where(BloodBank.pin_code == pin_code.strip())
    rows = db.scalars(stmt.order_by(BloodBank.id.asc())).all()

    # If reference hospital named in query (e.g. "near AIIMS Bhopal"), compute distances from that facility/bank
    ref_lat, ref_lon = lat, lon
    if ref_lat is None and query:
        q_low = query.lower()
        for b in rows:
            if any(tok in b.name.lower() for tok in q_low.split() if len(tok) > 3):
                ref_lat, ref_lon = b.lat, b.lon
                break

    q_low = (query or "").strip().lower()
    comp_clean = component or "whole_blood"
    results = []
    for b in rows:
        dist = haversine_km(ref_lat, ref_lon, b.lat, b.lon) if (ref_lat is not None and ref_lon is not None) else None
        avail_rec = None
        if blood_group:
            avail_rec = db.scalar(
                select(BloodAvailabilityRecord).where(
                    BloodAvailabilityRecord.blood_bank_id == b.id,
                    BloodAvailabilityRecord.blood_group == blood_group,
                    BloodAvailabilityRecord.component == comp_clean,
                )
            )
        ver_status = avail_rec.verification_status if avail_rec else b.verification_status
        src_name = avail_rec.source_name if avail_rec else b.source_name
        last_ver = (avail_rec.last_verified_at if avail_rec else b.last_verified_at)
        units_note = avail_rec.units_note if avail_rec else "Confirm live stock and component directly by phone."

        # Relevance boost if query mentions bank name or area
        score_boost = 0
        if q_low and (q_low in b.name.lower() or q_low in b.area.lower() or q_low in b.address.lower()):
            score_boost = -1000

        results.append((
            score_boost,
            dist if dist is not None else 999.0,
            {
                "id": b.id,
                "name": b.name,
                "city": b.city,
                "area": b.area,
                "pin_code": b.pin_code,
                "address": b.address,
                "phone": b.phone,
                "operating_hours": b.operating_hours,
                "bank_type": b.bank_type,
                "distance_km": dist,
                "directions_url": f"https://www.google.com/maps/search/?api=1&query={b.lat},{b.lon}",
                "supported_components": b.supported_components or [],
                "requested_blood_group": blood_group,
                "requested_component": comp_clean,
                "verification_status": ver_status,
                "source_name": src_name,
                "units_note": units_note,
                "last_verified_at": last_ver.isoformat() if last_ver else None,
            },
        ))

    results.sort(key=lambda x: (x[0], x[1]))
    items = [r[2] for r in results[:limit]]
    return {
        "blood_banks": items,
        "count": len(items),
        "live_integration_available": False,
        "safety_note": "TRACE cannot guarantee blood availability or compatibility. Always confirm live component availability directly with the licensed blood centre and your treating hospital's transfusion service.",
    }
