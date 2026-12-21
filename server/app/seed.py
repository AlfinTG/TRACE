"""Seed users, facilities, sample price entries and a demo care plan.

Run from the server folder:
    python -m app.seed
"""
from __future__ import annotations

import json
from datetime import date, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

import ai

from .config import (
    DATA_DIR,
    DEMO_ADMIN_EMAIL,
    DEMO_ADMIN_PASSWORD,
    DEMO_PATIENT_EMAIL,
    DEMO_PATIENT_PASSWORD,
)
from .database import SessionLocal, init_db
from .models import (
    CarePlan,
    Facility,
    GovernmentScheme,
    PlanItem,
    PriceEntry,
    ProviderEnquiry,
    ProviderOrganization,
    SchemeDocumentRequirement,
    SchemeEligibilityRule,
    User,
)
from .security import hash_password

AUTO_SCHEDULE = {
    "consultation": ("consultation", 2),
    "diagnostics": ("test", 4),
    "procedure": ("procedure", 7),
    "room": ("other", 7),
    "medicines": ("other", 10),
    "follow_up": ("follow_up", 14),
}


def seed_users(db: Session) -> dict:
    created = {}
    for email, name, password, role in [
        (DEMO_PATIENT_EMAIL, "Demo Patient", DEMO_PATIENT_PASSWORD, "patient"),
        (DEMO_ADMIN_EMAIL, "TRACE Admin", DEMO_ADMIN_PASSWORD, "admin"),
    ]:
        existing = db.scalar(select(User).where(User.email == email))
        if existing is None:
            db.add(User(email=email, name=name, password_hash=hash_password(password), role=role, subscription_tier="premium"))
            created[role] = email
        elif existing.subscription_tier != "premium":
            existing.subscription_tier = "premium"
    db.commit()
    return created


def seed_facilities(db: Session) -> int:
    if (db.scalar(select(func.count(Facility.id))) or 0) > 0:
        return 0
    data = json.loads((DATA_DIR / "facilities.json").read_text(encoding="utf-8"))
    for row in data["facilities"]:
        db.add(
            Facility(
                name=row["name"],
                kind=row.get("kind", "hospital"),
                city=row["city"],
                area=row["area"],
                address=row["address"],
                lat=row["lat"],
                lon=row["lon"],
                type=row["type"],
                price_band=row.get("price_band", "standard"),
                price_index=row.get("price_index", 1.0),
                emergency=row.get("emergency", False),
                specialties=row.get("specialties", []),
                services=row.get("services", []),
                description=row.get("description", ""),
                doctors=row.get("doctors", []),
            )
        )
    db.commit()
    return len(data["facilities"])


def seed_prices(db: Session) -> int:
    if (db.scalar(select(func.count(PriceEntry.id))) or 0) > 0:
        return 0
    facilities = list(db.scalars(select(Facility).order_by(Facility.id)))
    count = 0
    for fac in facilities:
        for treatment_id in ai.TREATMENT_IDS:
            est = ai.estimate_cost(treatment_id, fac.city, fac.type, "semi_private")
            price = int(round(est["mid"] * float(fac.price_index or 1.0) / 10.0) * 10)
            db.add(
                PriceEntry(
                    facility_id=fac.id,
                    treatment_slug=treatment_id,
                    price=price,
                    basis="Synthetic sample price: ML estimate x sample facility price index",
                )
            )
            count += 1
    db.commit()
    return count


def seed_demo_plan(db: Session) -> bool:
    patient = db.scalar(select(User).where(User.email == DEMO_PATIENT_EMAIL))
    if patient is None:
        return False
    existing = db.scalar(select(func.count(CarePlan.id)).where(CarePlan.user_id == patient.id)) or 0
    if existing:
        return False
    facility = db.scalar(select(Facility).where(Facility.name.like("Shalby%")))
    if facility is None:
        facility = db.scalar(select(Facility).order_by(Facility.id))
    if facility is None:
        return False
    est = ai.estimate_cost("knee_replacement", facility.city, facility.type, "semi_private")
    index = float(facility.price_index or 1.0)
    today = date.today()
    plan = CarePlan(
        user_id=patient.id,
        title="Knee replacement for my father",
        patient_relation="Father",
        treatment_slug="knee_replacement",
        city=facility.city,
        facility_id=facility.id,
        facility_name=facility.name,
        target_date=today + timedelta(days=14),
        budget=int(round(est["mid"] * index / 10) * 10),
        notes="Sample demo plan. Check implant brand and physiotherapy charges in writing.",
    )
    db.add(plan)
    db.flush()
    for item in est["items"]:
        kind, offset = AUTO_SCHEDULE.get(item["key"], ("other", 7))
        db.add(
            PlanItem(
                plan_id=plan.id,
                kind=kind,
                title=item["label"],
                planned_amount=int(round(item["mid"] * index / 10) * 10),
                due_date=today + timedelta(days=offset),
            )
        )
    db.commit()
    return True


def seed_schemes(db: Session) -> int:
    if (db.scalar(select(func.count(GovernmentScheme.id))) or 0) > 0:
        return 0

    catalog = [
        {
            "slug": "pmjay",
            "name": "Ayushman Bharat Pradhan Mantri Jan Arogya Yojana (PM-JAY)",
            "description": "Central government cashless secondary and tertiary hospitalisation cover for eligible vulnerable families across empanelled public and private hospitals.",
            "authority": "National Health Authority (NHA), Ministry of Health and Family Welfare, Government of India",
            "applicable_states": ["All India"],
            "category": "health_insurance",
            "beneficiary_categories": ["SECC 2011 deprived rural/occupational urban households", "NFSA / Antyodaya / BPL ration card holders (state-dependent)"],
            "benefits_summary": "Up to ₹5,00,000 per family per year for cashless secondary and tertiary care hospitalisation at empanelled hospitals.",
            "limitations_summary": "Covers inpatient hospitalisation and listed packages; routine OPD consultations without admission are generally excluded. Final eligibility depends on official NHA beneficiary list.",
            "verification_instructions": "Check your family name or ration card on the official NHA Beneficiary Portal (beneficiary.nha.gov.in) using mobile OTP.",
            "official_source_url": "https://nha.gov.in/PM-JAY",
            "official_verification_url": "https://beneficiary.nha.gov.in/",
            "application_url": "https://beneficiary.nha.gov.in/",
            "last_verified_at": "2026-12-20",
            "rule_version": "pmjay-v1.0",
            "is_active": True,
            "rules": [
                {"criterion_key": "state", "criterion_type": "state", "operator": "in", "expected_value": {"value": ["All India"]}, "required": True, "rule_group": "core", "explanation": "Resident of India (central scheme across participating states/UTs)", "source_reference": "https://nha.gov.in/PM-JAY"},
                {"criterion_key": "ration_card_category", "criterion_type": "alternative", "operator": "in", "expected_value": {"value": ["bpl", "aay", "secc_eligible"]}, "required": True, "rule_group": "beneficiary_pathway", "explanation": "BPL / Antyodaya (AAY) ration card or SECC 2011 eligible household", "source_reference": "https://nha.gov.in/PM-JAY"},
                {"criterion_key": "occupation_category", "criterion_type": "alternative", "operator": "in", "expected_value": {"value": ["unorganised_worker", "daily_wage", "agriculture_labour"]}, "required": True, "rule_group": "beneficiary_pathway", "explanation": "Eligible occupational / vulnerable household category (subject to SECC / state list)", "source_reference": "https://nha.gov.in/PM-JAY"},
            ],
            "documents": [
                {"document_type": "identity_proof", "title": "Government Photo ID", "description": "Valid government photo identity document for e-KYC at hospital/CSC.", "mandatory": True, "applicable_condition": "All applicants"},
                {"document_type": "ration_card", "title": "Ration Card / NFSA Family ID", "description": "NFSA, BPL, or Antyodaya ration card or SECC family identifier.", "mandatory": True, "applicable_condition": "For family linkage verification"},
                {"document_type": "residence_proof", "title": "State Residence Proof", "description": "Address or domicile proof if required by state health agency.", "mandatory": False, "applicable_condition": "State-specific verification"},
            ],
        },
        {
            "slug": "pmjay-vaya-vandana",
            "name": "Ayushman Vaya Vandana Yojana (Senior Citizens 70+)",
            "description": "Cashless hospitalisation coverage for all Indian senior citizens aged 70 years and above, irrespective of socio-economic status.",
            "authority": "National Health Authority (NHA), Ministry of Health and Family Welfare, Government of India",
            "applicable_states": ["All India"],
            "category": "senior_citizen",
            "beneficiary_categories": ["All citizens aged 70 years and above"],
            "benefits_summary": "Up to ₹5,00,000 per year top-up/dedicated cashless hospitalisation cover for seniors aged 70+ across empanelled hospitals.",
            "limitations_summary": "Applicable only to individuals aged 70 years or older. Beneficiaries already covered under CGHS/ECHS/ESIC may need to choose one scheme.",
            "verification_instructions": "Register and generate your Ayushman Vaya Vandana Card on beneficiary.nha.gov.in.",
            "official_source_url": "https://nha.gov.in/PM-JAY",
            "official_verification_url": "https://beneficiary.nha.gov.in/",
            "application_url": "https://beneficiary.nha.gov.in/",
            "last_verified_at": "2026-12-20",
            "rule_version": "vaya-v1.0",
            "is_active": True,
            "rules": [
                {"criterion_key": "state", "criterion_type": "state", "operator": "in", "expected_value": {"value": ["All India"]}, "required": True, "rule_group": "core", "explanation": "Resident of India", "source_reference": "https://nha.gov.in/PM-JAY"},
                {"criterion_key": "age", "criterion_type": "mandatory", "operator": "gte", "expected_value": {"value": 70}, "required": True, "rule_group": "core", "explanation": "Applicant age is 70 years or above", "source_reference": "https://nha.gov.in/PM-JAY"},
            ],
            "documents": [
                {"document_type": "identity_proof", "title": "Age & Identity Proof (70+)", "description": "Official ID showing date of birth confirming age 70 years or above.", "mandatory": True, "applicable_condition": "All applicants aged 70+"},
                {"document_type": "residence_proof", "title": "Address Proof", "description": "Current residential address proof.", "mandatory": False, "applicable_condition": "If not present on primary ID"},
            ],
        },
        {
            "slug": "mp-niramayam",
            "name": "Ayushman Bharat Niramayam Madhya Pradesh",
            "description": "Madhya Pradesh state implementation of PM-JAY providing cashless hospitalisation to eligible MP Samagra / NFSA / Sambal / SECC families.",
            "authority": "State Health Agency, Government of Madhya Pradesh",
            "applicable_states": ["Madhya Pradesh"],
            "category": "state_health_insurance",
            "beneficiary_categories": ["MP NFSA / BPL / Antyodaya families", "MP Sambal / Building & Other Construction Workers", "SECC 2011 MP households"],
            "benefits_summary": "Cashless inpatient treatment up to ₹5,00,000 per family per year at empanelled hospitals in Madhya Pradesh and across India.",
            "limitations_summary": "Requires Madhya Pradesh domicile/Samagra linkage and eligible category. Exact package coverage depends on empanelled hospital tier.",
            "verification_instructions": "Verify your Samagra ID or Ration Card status on ayushmanbharat.mp.gov.in or beneficiary.nha.gov.in.",
            "official_source_url": "https://ayushmanbharat.mp.gov.in/",
            "official_verification_url": "https://beneficiary.nha.gov.in/",
            "application_url": "https://ayushmanbharat.mp.gov.in/",
            "last_verified_at": "2026-12-20",
            "rule_version": "mp-niramayam-v1.0",
            "is_active": True,
            "rules": [
                {"criterion_key": "state", "criterion_type": "state", "operator": "eq", "expected_value": {"value": "Madhya Pradesh"}, "required": True, "rule_group": "core", "explanation": "Resident of Madhya Pradesh", "source_reference": "https://ayushmanbharat.mp.gov.in/"},
                {"criterion_key": "ration_card_category", "criterion_type": "alternative", "operator": "in", "expected_value": {"value": ["bpl", "aay", "secc_eligible", "nfsa_priority"]}, "required": True, "rule_group": "mp_category", "explanation": "MP NFSA / BPL / AAY / SECC eligible household", "source_reference": "https://ayushmanbharat.mp.gov.in/"},
                {"criterion_key": "occupation_category", "criterion_type": "alternative", "operator": "in", "expected_value": {"value": ["unorganised_worker", "construction_worker", "sambal_worker"]}, "required": True, "rule_group": "mp_category", "explanation": "Registered MP Sambal / unorganised / construction worker", "source_reference": "https://ayushmanbharat.mp.gov.in/"},
            ],
            "documents": [
                {"document_type": "beneficiary_document", "title": "MP Samagra Family ID", "description": "8-digit/9-digit Samagra ID issued by Government of Madhya Pradesh.", "mandatory": True, "applicable_condition": "All MP applicants"},
                {"document_type": "ration_card", "title": "MP NFSA / BPL / Sambal Card", "description": "Ration card or Sambal registration card.", "mandatory": True, "applicable_condition": "Category verification"},
                {"document_type": "identity_proof", "title": "Government Photo ID", "description": "Valid government ID for e-KYC.", "mandatory": True, "applicable_condition": "All applicants"},
            ],
        },
        {
            "slug": "jsy-maternal",
            "name": "Janani Suraksha Yojana (JSY)",
            "description": "National Health Mission safe motherhood intervention promoting institutional delivery among pregnant women, with special focus on low-performing states including Madhya Pradesh.",
            "authority": "National Health Mission (NHM), Ministry of Health and Family Welfare",
            "applicable_states": ["All India"],
            "category": "maternal_health",
            "beneficiary_categories": ["Pregnant women opting for institutional delivery in government or accredited private health facilities"],
            "benefits_summary": "Cash assistance for institutional delivery (higher incentive in rural/urban areas of Low Performing States such as Madhya Pradesh) plus free delivery care at public hospitals.",
            "limitations_summary": "Applies specifically to pregnant women delivering at government or JSY-accredited facilities. Exact cash incentive amount varies by rural/urban area and state.",
            "verification_instructions": "Register at your nearest ANM / ASHA worker or government primary health centre (PHC/CHC) with your MCP card.",
            "official_source_url": "https://nhm.gov.in/index1.php?lang=1&level=3&sublinkid=841&lid=309",
            "official_verification_url": "",
            "application_url": "https://nhm.gov.in/index1.php?lang=1&level=3&sublinkid=841&lid=309",
            "last_verified_at": "2026-12-20",
            "rule_version": "jsy-v1.0",
            "is_active": True,
            "rules": [
                {"criterion_key": "state", "criterion_type": "state", "operator": "in", "expected_value": {"value": ["All India"]}, "required": True, "rule_group": "core", "explanation": "Resident of India", "source_reference": "https://nhm.gov.in/"},
                {"criterion_key": "is_pregnant_or_lactating", "criterion_type": "mandatory", "operator": "bool_true", "expected_value": {"value": True}, "required": True, "rule_group": "core", "explanation": "Currently pregnant / seeking institutional delivery care", "source_reference": "https://nhm.gov.in/"},
            ],
            "documents": [
                {"document_type": "beneficiary_document", "title": "Mother & Child Protection (MCP) Card", "description": "Antenatal registration card issued by ASHA/ANM or government clinic.", "mandatory": True, "applicable_condition": "All JSY applicants"},
                {"document_type": "identity_proof", "title": "Government Photo ID", "description": "Identity document of the expectant mother.", "mandatory": True, "applicable_condition": "All applicants"},
                {"document_type": "ration_card", "title": "BPL / Ration Card (if applicable)", "description": "Needed in High Performing States; in Low Performing States like MP, all pregnant women delivering in public facilities are covered (verify locally).", "mandatory": False, "applicable_condition": "State-dependent"},
            ],
        },
        {
            "slug": "rashtriya-arogya-nidhi",
            "name": "Rashtriya Arogya Nidhi (RAN)",
            "description": "Central financial assistance for patients living below the poverty line (BPL) suffering from major life-threatening diseases requiring super-specialty treatment at government hospitals.",
            "authority": "Ministry of Health and Family Welfare, Government of India",
            "applicable_states": ["All India"],
            "category": "critical_illness",
            "beneficiary_categories": ["Below Poverty Line (BPL) patients with life-threatening illnesses treated at government hospitals / AIIMS"],
            "benefits_summary": "One-time financial assistance (revolving fund / grant) toward treatment of major life-threatening diseases at designated government super-specialty hospitals.",
            "limitations_summary": "Central/State government employees are excluded. Treatment must generally be at designated government hospitals. Income threshold and approval require medical superintendent & MoHFW review (Needs verification for exact state BPL cutoff).",
            "verification_instructions": "Apply through the Medical Superintendent of the treating government hospital (e.g., AIIMS Bhopal) with BPL and income certificates.",
            "official_source_url": "https://mohfw.gov.in/",
            "official_verification_url": "",
            "application_url": "https://mohfw.gov.in/",
            "last_verified_at": "Needs verification (hospital MS routing)",
            "rule_version": "ran-v1.0",
            "is_active": True,
            "rules": [
                {"criterion_key": "state", "criterion_type": "state", "operator": "in", "expected_value": {"value": ["All India"]}, "required": True, "rule_group": "core", "explanation": "Resident of India", "source_reference": "https://mohfw.gov.in/"},
                {"criterion_key": "ration_card_category", "criterion_type": "mandatory", "operator": "in", "expected_value": {"value": ["bpl", "aay"]}, "required": True, "rule_group": "core", "explanation": "Below Poverty Line (BPL) / Antyodaya status", "source_reference": "https://mohfw.gov.in/"},
                {"criterion_key": "critical_illness", "criterion_type": "mandatory", "operator": "bool_true", "expected_value": {"value": True}, "required": True, "rule_group": "core", "explanation": "Suffering from a major life-threatening illness requiring super-specialty government hospital care", "source_reference": "https://mohfw.gov.in/"},
            ],
            "documents": [
                {"document_type": "income_certificate", "title": "Official Income Certificate", "description": "Income certificate issued by competent revenue authority (Tehsildar / SDM).", "mandatory": True, "applicable_condition": "All RAN applicants"},
                {"document_type": "ration_card", "title": "BPL Ration Card", "description": "Proof of Below Poverty Line household status.", "mandatory": True, "applicable_condition": "All RAN applicants"},
                {"document_type": "beneficiary_document", "title": "Treating Government Hospital Estimate & Clinical Summary", "description": "Signed cost estimate and clinical note from the treating government hospital Medical Superintendent.", "mandatory": True, "applicable_condition": "Hospital submission"},
            ],
        },
    ]

    for item in catalog:
        scheme = GovernmentScheme(
            slug=item["slug"],
            name=item["name"],
            description=item["description"],
            authority=item["authority"],
            applicable_states=item["applicable_states"],
            category=item["category"],
            beneficiary_categories=item["beneficiary_categories"],
            benefits_summary=item["benefits_summary"],
            limitations_summary=item["limitations_summary"],
            verification_instructions=item["verification_instructions"],
            official_source_url=item["official_source_url"],
            official_verification_url=item["official_verification_url"],
            application_url=item["application_url"],
            last_verified_at=item["last_verified_at"],
            rule_version=item["rule_version"],
            is_active=item["is_active"],
        )
        db.add(scheme)
        db.flush()
        for r in item["rules"]:
            db.add(SchemeEligibilityRule(scheme_id=scheme.id, **r))
        for d in item["documents"]:
            db.add(SchemeDocumentRequirement(scheme_id=scheme.id, **d))

    db.commit()
    return len(catalog)


def seed_provider_workspace(db: Session) -> int:
    if (db.scalar(select(func.count(ProviderOrganization.id))) or 0) > 0:
        return 0
    fac = db.scalar(select(Facility).order_by(Facility.id.asc()))
    org = ProviderOrganization(
        name=fac.name if fac else "TRACE Partner Clinic Indore",
        city=fac.city if fac else "Indore",
        facility_id=fac.id if fac else None,
        is_active=True,
    )
    db.add(org)
    db.flush()

    admin_user = db.scalar(select(User).where(User.email == DEMO_ADMIN_EMAIL))
    if admin_user and admin_user.organization_id is None:
        admin_user.organization_id = org.id

    sample_enquiries = [
        ProviderEnquiry(
            organization_id=org.id,
            patient_name="Sample Patient A",
            category="cost_enquiry",
            summary="Requested indicative knee replacement estimate and semi-private room availability.",
            status="pending",
        ),
        ProviderEnquiry(
            organization_id=org.id,
            patient_name="Sample Patient B",
            category="document_followup",
            summary="Asked which documents are needed for PM-JAY pre-verification before admission.",
            status="pending",
        ),
    ]
    for eq in sample_enquiries:
        db.add(eq)
    db.commit()
    return len(sample_enquiries)


def seed_database(db: Session) -> dict:
    from .services.question_intelligence import seed_question_library
    from .services.blood_intelligence import seed_blood_banks

    users = seed_users(db)
    facilities = seed_facilities(db)
    prices = seed_prices(db)
    demo_plan = seed_demo_plan(db)
    schemes = seed_schemes(db)
    enquiries = seed_provider_workspace(db)
    questions = seed_question_library(db)
    blood_banks = seed_blood_banks(db)
    return {
        "users_created": users,
        "facilities_created": facilities,
        "prices_created": prices,
        "demo_plan_created": demo_plan,
        "schemes_created": schemes,
        "enquiries_created": enquiries,
        "questions_created": questions,
        "blood_banks_created": blood_banks,
    }


def main() -> None:
    init_db()
    with SessionLocal() as db:
        summary = seed_database(db)
        print("Seed done:", summary)
        print(f"Facilities: {db.scalar(select(func.count(Facility.id)))}")
        print(f"Price entries: {db.scalar(select(func.count(PriceEntry.id)))}")
        print(f"Users: {db.scalar(select(func.count(User.id)))}")


if __name__ == "__main__":
    main()
