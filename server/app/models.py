"""SQLAlchemy table definitions."""
from __future__ import annotations

from datetime import date, datetime, timezone

from sqlalchemy import JSON, Boolean, Date, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(120))
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[str] = mapped_column(String(20), default="patient")  # patient | staff | admin
    subscription_tier: Mapped[str] = mapped_column(String(20), default="free")  # free | premium
    organization_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    login_count: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class AuthSession(Base):
    __tablename__ = "auth_sessions"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(DateTime)


class Facility(Base):
    __tablename__ = "facilities"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    kind: Mapped[str] = mapped_column(String(40), default="hospital")
    city: Mapped[str] = mapped_column(String(60), index=True)
    area: Mapped[str] = mapped_column(String(120))
    address: Mapped[str] = mapped_column(String(300))
    lat: Mapped[float] = mapped_column(Float)
    lon: Mapped[float] = mapped_column(Float)
    type: Mapped[str] = mapped_column(String(20), default="private")
    price_band: Mapped[str] = mapped_column(String(20), default="standard")
    price_index: Mapped[float] = mapped_column(Float, default=1.0)
    emergency: Mapped[bool] = mapped_column(Boolean, default=False)
    specialties: Mapped[list] = mapped_column(JSON, default=list)
    services: Mapped[list] = mapped_column(JSON, default=list)
    description: Mapped[str] = mapped_column(Text, default="")
    doctors: Mapped[list] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    prices: Mapped[list["PriceEntry"]] = relationship(
        back_populates="facility", cascade="all, delete-orphan", order_by="PriceEntry.treatment_slug"
    )


class PriceEntry(Base):
    __tablename__ = "price_entries"
    __table_args__ = (UniqueConstraint("facility_id", "treatment_slug", name="uq_facility_treatment"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    facility_id: Mapped[int] = mapped_column(ForeignKey("facilities.id", ondelete="CASCADE"), index=True)
    treatment_slug: Mapped[str] = mapped_column(String(80), index=True)
    price: Mapped[int] = mapped_column(Integer)
    basis: Mapped[str] = mapped_column(String(300), default="Synthetic sample price")
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    facility: Mapped[Facility] = relationship(back_populates="prices")


class TriageLog(Base):
    __tablename__ = "triage_logs"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    query: Mapped[str] = mapped_column(Text)
    language: Mapped[str] = mapped_column(String(10), default="en")
    city: Mapped[str] = mapped_column(String(60), default="Indore")
    top_specialty: Mapped[str] = mapped_column(String(60))
    confidence: Mapped[float] = mapped_column(Float, default=0.0)
    emergency: Mapped[bool] = mapped_column(Boolean, default=False)
    alternates: Mapped[list] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


class EstimateLog(Base):
    __tablename__ = "estimate_logs"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    treatment_slug: Mapped[str] = mapped_column(String(80))
    city: Mapped[str] = mapped_column(String(60))
    hospital_type: Mapped[str] = mapped_column(String(20))
    room_class: Mapped[str] = mapped_column(String(20))
    low: Mapped[int] = mapped_column(Integer)
    mid: Mapped[int] = mapped_column(Integer)
    high: Mapped[int] = mapped_column(Integer)
    confidence: Mapped[str] = mapped_column(String(20))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


class BillCheckLog(Base):
    __tablename__ = "bill_check_logs"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    treatment_slug: Mapped[str] = mapped_column(String(80))
    city: Mapped[str] = mapped_column(String(60))
    hospital_type: Mapped[str] = mapped_column(String(20))
    room_class: Mapped[str] = mapped_column(String(20))
    quoted_total: Mapped[int] = mapped_column(Integer)
    benchmark_low: Mapped[int] = mapped_column(Integer)
    benchmark_mid: Mapped[int] = mapped_column(Integer)
    benchmark_high: Mapped[int] = mapped_column(Integer)
    verdict: Mapped[str] = mapped_column(String(20))
    flags_count: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


class CarePlan(Base):
    __tablename__ = "care_plans"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(160))
    patient_relation: Mapped[str] = mapped_column(String(60), default="Self")
    treatment_slug: Mapped[str] = mapped_column(String(80))
    city: Mapped[str] = mapped_column(String(60), default="Indore")
    facility_id: Mapped[int | None] = mapped_column(ForeignKey("facilities.id", ondelete="SET NULL"), nullable=True)
    facility_name: Mapped[str] = mapped_column(String(200), default="")
    target_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    budget: Mapped[int] = mapped_column(Integer, default=0)
    notes: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    items: Mapped[list["PlanItem"]] = relationship(
        back_populates="plan", cascade="all, delete-orphan", order_by="PlanItem.due_date"
    )
    expenses: Mapped[list["Expense"]] = relationship(
        back_populates="plan", cascade="all, delete-orphan", order_by="Expense.spent_on"
    )


class PlanItem(Base):
    __tablename__ = "plan_items"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    plan_id: Mapped[int] = mapped_column(ForeignKey("care_plans.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(20), default="other")
    title: Mapped[str] = mapped_column(String(120))
    planned_amount: Mapped[int] = mapped_column(Integer, default=0)
    due_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    done: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    plan: Mapped[CarePlan] = relationship(back_populates="items")


class Expense(Base):
    __tablename__ = "expenses"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    plan_id: Mapped[int] = mapped_column(ForeignKey("care_plans.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(200))
    category: Mapped[str] = mapped_column(String(40), default="other")
    amount: Mapped[int] = mapped_column(Integer)
    spent_on: Mapped[date] = mapped_column(Date)
    note: Mapped[str] = mapped_column(String(300), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    plan: Mapped[CarePlan] = relationship(back_populates="expenses")


class HealthProfile(Base):
    __tablename__ = "health_profiles"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    full_name: Mapped[str] = mapped_column(String(120), default="")
    age: Mapped[int | None] = mapped_column(Integer, nullable=True)
    sex: Mapped[str] = mapped_column(String(20), default="")
    city: Mapped[str] = mapped_column(String(60), default="Indore")
    phone: Mapped[str] = mapped_column(String(30), default="")
    blood_group: Mapped[str] = mapped_column(String(10), default="")
    allergies: Mapped[str] = mapped_column(String(300), default="")
    conditions: Mapped[str] = mapped_column(String(300), default="")
    insurance_provider: Mapped[str] = mapped_column(String(120), default="")
    policy_type: Mapped[str] = mapped_column(String(60), default="")
    emergency_contact: Mapped[str] = mapped_column(String(120), default="")
    consent: Mapped[bool] = mapped_column(Boolean, default=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


class ShortlistItem(Base):
    __tablename__ = "shortlist_items"
    __table_args__ = (UniqueConstraint("user_id", "facility_id", name="uq_user_shortlist_facility"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    facility_id: Mapped[int] = mapped_column(ForeignKey("facilities.id", ondelete="CASCADE"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class SharedComparison(Base):
    __tablename__ = "shared_comparisons"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    token: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    treatment_slug: Mapped[str] = mapped_column(String(80))
    city: Mapped[str] = mapped_column(String(60), default="Indore")
    room_class: Mapped[str] = mapped_column(String(20), default="semi_private")
    priority: Mapped[str] = mapped_column(String(20), default="lowest_cost")
    hospital_ids: Mapped[list] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class AssistantFeedback(Base):
    __tablename__ = "assistant_feedback"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    triage_log_id: Mapped[int | None] = mapped_column(ForeignKey("triage_logs.id", ondelete="SET NULL"), nullable=True)
    question: Mapped[str] = mapped_column(Text, default="")
    vote: Mapped[str] = mapped_column(String(10))  # up | down
    comment: Mapped[str] = mapped_column(String(500), default="")
    model_version: Mapped[str] = mapped_column(String(40), default="v2")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


class AdminAuditLog(Base):
    __tablename__ = "admin_audit_logs"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    admin_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    admin_email: Mapped[str] = mapped_column(String(255), default="")
    modified_table: Mapped[str] = mapped_column(String(60))
    record_id: Mapped[str] = mapped_column(String(60))
    operation: Mapped[str] = mapped_column(String(20))  # create | update | delete
    previous_value: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    new_value: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


class FamilyMember(Base):
    __tablename__ = "family_members"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    full_name: Mapped[str] = mapped_column(String(120))
    relation: Mapped[str] = mapped_column(String(40), default="dependent")
    age: Mapped[int | None] = mapped_column(Integer, nullable=True)
    sex: Mapped[str] = mapped_column(String(20), default="")
    city: Mapped[str] = mapped_column(String(60), default="Indore")
    conditions: Mapped[str] = mapped_column(String(300), default="")
    blood_group: Mapped[str] = mapped_column(String(10), default="")
    allergies: Mapped[str] = mapped_column(String(300), default="")
    is_minor: Mapped[bool] = mapped_column(Boolean, default=False)
    consent_granted: Mapped[bool] = mapped_column(Boolean, default=True)
    consent_revoked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


class TreatmentJourney(Base):
    __tablename__ = "treatment_journeys"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(160))
    condition: Mapped[str] = mapped_column(String(120), default="")
    treatment_slug: Mapped[str] = mapped_column(String(80), default="")
    hospital_id: Mapped[int | None] = mapped_column(ForeignKey("facilities.id", ondelete="SET NULL"), nullable=True)
    hospital_name: Mapped[str] = mapped_column(String(160), default="")
    doctor_name: Mapped[str] = mapped_column(String(120), default="")
    care_plan_id: Mapped[int | None] = mapped_column(ForeignKey("care_plans.id", ondelete="SET NULL"), nullable=True)
    description: Mapped[str] = mapped_column(Text, default="")
    start_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    expected_end_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="planned", index=True)  # planned | ongoing | completed | paused | cancelled
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    milestones: Mapped[list["JourneyMilestone"]] = relationship(back_populates="journey", cascade="all, delete-orphan")
    appointments: Mapped[list["JourneyAppointment"]] = relationship(back_populates="journey", cascade="all, delete-orphan")
    expenses: Mapped[list["JourneyExpense"]] = relationship(back_populates="journey", cascade="all, delete-orphan")
    documents: Mapped[list["JourneyDocument"]] = relationship(back_populates="journey", cascade="all, delete-orphan")


class JourneyMilestone(Base):
    __tablename__ = "journey_milestones"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    journey_id: Mapped[int] = mapped_column(ForeignKey("treatment_journeys.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(180))
    description: Mapped[str] = mapped_column(Text, default="")
    category: Mapped[str] = mapped_column(String(60), default="initial_consultation")
    scheduled_date: Mapped[date | None] = mapped_column(Date, nullable=True, index=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="upcoming", index=True)  # upcoming | in_progress | completed | skipped | cancelled
    notes: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    journey: Mapped[TreatmentJourney] = relationship(back_populates="milestones")


class JourneyAppointment(Base):
    __tablename__ = "journey_appointments"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    journey_id: Mapped[int] = mapped_column(ForeignKey("treatment_journeys.id", ondelete="CASCADE"), index=True)
    doctor_name: Mapped[str] = mapped_column(String(120))
    hospital_name: Mapped[str] = mapped_column(String(160), default="")
    appointment_date: Mapped[date] = mapped_column(Date, index=True)
    appointment_time: Mapped[str] = mapped_column(String(20), default="")
    appointment_type: Mapped[str] = mapped_column(String(60), default="consultation")
    notes: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(20), default="scheduled", index=True)  # scheduled | completed | cancelled | rescheduled
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    journey: Mapped[TreatmentJourney] = relationship(back_populates="appointments")


class JourneyExpense(Base):
    __tablename__ = "journey_expenses"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    journey_id: Mapped[int] = mapped_column(ForeignKey("treatment_journeys.id", ondelete="CASCADE"), index=True)
    milestone_id: Mapped[int | None] = mapped_column(ForeignKey("journey_milestones.id", ondelete="SET NULL"), nullable=True, index=True)
    title: Mapped[str] = mapped_column(String(180))
    category: Mapped[str] = mapped_column(String(60), default="other", index=True)
    amount: Mapped[int] = mapped_column(Integer)
    expense_date: Mapped[date] = mapped_column(Date, index=True)
    description: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    journey: Mapped[TreatmentJourney] = relationship(back_populates="expenses")


class JourneyDocument(Base):
    __tablename__ = "journey_documents"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    journey_id: Mapped[int] = mapped_column(ForeignKey("treatment_journeys.id", ondelete="CASCADE"), index=True)
    milestone_id: Mapped[int | None] = mapped_column(ForeignKey("journey_milestones.id", ondelete="SET NULL"), nullable=True, index=True)
    title: Mapped[str] = mapped_column(String(180))
    document_type: Mapped[str] = mapped_column(String(60), default="other")
    document_reference: Mapped[str] = mapped_column(String(260), default="")
    file_name: Mapped[str] = mapped_column(String(180), default="")
    mime_type: Mapped[str] = mapped_column(String(100), default="text/plain")
    file_size: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)

    journey: Mapped[TreatmentJourney] = relationship(back_populates="documents")


class GovernmentScheme(Base):
    __tablename__ = "government_schemes"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    slug: Mapped[str] = mapped_column(String(80), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text, default="")
    authority: Mapped[str] = mapped_column(String(200), default="")
    applicable_states: Mapped[list] = mapped_column(JSON, default=list)  # ["All India"] or ["Madhya Pradesh"]
    category: Mapped[str] = mapped_column(String(80), default="health_insurance", index=True)
    beneficiary_categories: Mapped[list] = mapped_column(JSON, default=list)
    benefits_summary: Mapped[str] = mapped_column(Text, default="")
    limitations_summary: Mapped[str] = mapped_column(Text, default="")
    verification_instructions: Mapped[str] = mapped_column(Text, default="")
    official_source_url: Mapped[str] = mapped_column(String(300), default="")
    official_verification_url: Mapped[str] = mapped_column(String(300), default="")
    application_url: Mapped[str] = mapped_column(String(300), default="")
    last_verified_at: Mapped[str] = mapped_column(String(40), default="Needs verification")
    rule_version: Mapped[str] = mapped_column(String(30), default="v1.0")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    rules: Mapped[list["SchemeEligibilityRule"]] = relationship(back_populates="scheme", cascade="all, delete-orphan")
    document_requirements: Mapped[list["SchemeDocumentRequirement"]] = relationship(back_populates="scheme", cascade="all, delete-orphan")


class SchemeEligibilityRule(Base):
    __tablename__ = "scheme_eligibility_rules"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    scheme_id: Mapped[int] = mapped_column(ForeignKey("government_schemes.id", ondelete="CASCADE"), index=True)
    criterion_key: Mapped[str] = mapped_column(String(60))
    criterion_type: Mapped[str] = mapped_column(String(40), default="mandatory")  # mandatory | alternative | state
    operator: Mapped[str] = mapped_column(String(20), default="eq")  # eq | in | gte | lte | bool_true
    expected_value: Mapped[dict] = mapped_column(JSON, default=dict)  # {"value": ...}
    required: Mapped[bool] = mapped_column(Boolean, default=True)
    rule_group: Mapped[str] = mapped_column(String(40), default="core")
    explanation: Mapped[str] = mapped_column(String(300), default="")
    source_reference: Mapped[str] = mapped_column(String(240), default="")

    scheme: Mapped[GovernmentScheme] = relationship(back_populates="rules")


class SchemeDocumentRequirement(Base):
    __tablename__ = "scheme_document_requirements"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    scheme_id: Mapped[int] = mapped_column(ForeignKey("government_schemes.id", ondelete="CASCADE"), index=True)
    document_type: Mapped[str] = mapped_column(String(60))  # identity_proof | residence_proof | income_certificate | ration_card | beneficiary_document
    title: Mapped[str] = mapped_column(String(160))
    description: Mapped[str] = mapped_column(String(300), default="")
    mandatory: Mapped[bool] = mapped_column(Boolean, default=True)
    applicable_condition: Mapped[str] = mapped_column(String(200), default="All applicants")

    scheme: Mapped[GovernmentScheme] = relationship(back_populates="document_requirements")


class SchemeEligibilityAssessment(Base):
    __tablename__ = "scheme_eligibility_assessments"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    family_member_id: Mapped[int | None] = mapped_column(ForeignKey("family_members.id", ondelete="SET NULL"), nullable=True, index=True)
    scheme_id: Mapped[int] = mapped_column(ForeignKey("government_schemes.id", ondelete="CASCADE"), index=True)
    status: Mapped[str] = mapped_column(String(40), index=True)  # POTENTIAL_MATCH | MORE_INFORMATION_REQUIRED | CRITERIA_NOT_MATCHED | OFFICIAL_VERIFICATION_REQUIRED | VERIFIED
    answers: Mapped[dict] = mapped_column(JSON, default=dict)
    matched_criteria: Mapped[list] = mapped_column(JSON, default=list)
    unmet_criteria: Mapped[list] = mapped_column(JSON, default=list)
    missing_information: Mapped[list] = mapped_column(JSON, default=list)
    explanation: Mapped[str] = mapped_column(Text, default="")
    evaluated_rule_version: Mapped[str] = mapped_column(String(30), default="v1.0")
    source_verification_note: Mapped[str] = mapped_column(String(300), default="")
    assessed_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)

    scheme: Mapped[GovernmentScheme] = relationship()


class ProviderOrganization(Base):
    __tablename__ = "provider_organizations"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    city: Mapped[str] = mapped_column(String(60), default="Indore")
    facility_id: Mapped[int | None] = mapped_column(ForeignKey("facilities.id", ondelete="SET NULL"), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class ProviderEnquiry(Base):
    __tablename__ = "provider_enquiries"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    organization_id: Mapped[int] = mapped_column(ForeignKey("provider_organizations.id", ondelete="CASCADE"), index=True)
    patient_name: Mapped[str] = mapped_column(String(120))
    category: Mapped[str] = mapped_column(String(60), default="cost_enquiry")  # cost_enquiry | appointment | document_followup
    summary: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(30), default="pending", index=True)  # pending | drafted | responded | closed
    draft_reply: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


class AgentSession(Base):
    __tablename__ = "agent_sessions"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    role: Mapped[str] = mapped_column(String(20), default="patient")
    organization_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    surface: Mapped[str] = mapped_column(String(20), default="patient")  # patient | provider
    status: Mapped[str] = mapped_column(String(20), default="active", index=True)  # active | closed
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class AgentTask(Base):
    __tablename__ = "agent_tasks"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    session_id: Mapped[int] = mapped_column(ForeignKey("agent_sessions.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    organization_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    objective: Mapped[str] = mapped_column(Text)
    intent: Mapped[str] = mapped_column(String(40), default="information")
    status: Mapped[str] = mapped_column(String(30), default="CREATED", index=True)
    final_response: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    steps: Mapped[list["AgentTaskStep"]] = relationship(back_populates="task", cascade="all, delete-orphan")
    approvals: Mapped[list["AgentApproval"]] = relationship(back_populates="task", cascade="all, delete-orphan")


class AgentTaskStep(Base):
    __tablename__ = "agent_task_steps"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    task_id: Mapped[int] = mapped_column(ForeignKey("agent_tasks.id", ondelete="CASCADE"), index=True)
    step_order: Mapped[int] = mapped_column(Integer, default=1)
    description: Mapped[str] = mapped_column(String(300))
    tool_name: Mapped[str] = mapped_column(String(80))
    parameters: Mapped[dict] = mapped_column(JSON, default=dict)
    depends_on_step_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    expected_output: Mapped[str] = mapped_column(String(300), default="")
    requires_approval: Mapped[bool] = mapped_column(Boolean, default=False)
    status: Mapped[str] = mapped_column(String(30), default="PENDING", index=True)
    result_summary: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    error_detail: Mapped[str] = mapped_column(String(400), default="")
    idempotency_key: Mapped[str] = mapped_column(String(80), default="", index=True)
    executed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    task: Mapped[AgentTask] = relationship(back_populates="steps")


class AgentApproval(Base):
    __tablename__ = "agent_approvals"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    task_id: Mapped[int] = mapped_column(ForeignKey("agent_tasks.id", ondelete="CASCADE"), index=True)
    step_id: Mapped[int] = mapped_column(ForeignKey("agent_task_steps.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    organization_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    action_name: Mapped[str] = mapped_column(String(80))
    action_summary: Mapped[str] = mapped_column(String(300))
    parameters: Mapped[dict] = mapped_column(JSON, default=dict)
    action_hash: Mapped[str] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(20), default="PENDING", index=True)  # PENDING | APPROVED | REJECTED | EXPIRED | CANCELLED | EXECUTING | COMPLETED | FAILED
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(DateTime)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    task: Mapped[AgentTask] = relationship(back_populates="approvals")


class AgentActivityLog(Base):
    __tablename__ = "agent_activity_logs"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    task_id: Mapped[int | None] = mapped_column(ForeignKey("agent_tasks.id", ondelete="CASCADE"), nullable=True, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    organization_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    event_type: Mapped[str] = mapped_column(String(60), index=True)
    event_meta: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


class AgentMessage(Base):
    __tablename__ = "agent_messages"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    session_id: Mapped[int] = mapped_column(ForeignKey("agent_sessions.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    role: Mapped[str] = mapped_column(String(20))  # user | assistant
    content: Mapped[str] = mapped_column(Text)
    task_id: Mapped[int | None] = mapped_column(ForeignKey("agent_tasks.id", ondelete="SET NULL"), nullable=True, index=True)
    cards: Mapped[list] = mapped_column(JSON, default=list)
    quick_replies: Mapped[list] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


class MedicalDocument(Base):
    __tablename__ = "medical_documents"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    family_member_id: Mapped[int | None] = mapped_column(ForeignKey("family_members.id", ondelete="SET NULL"), nullable=True, index=True)
    patient_confirmed: Mapped[bool] = mapped_column(Boolean, default=False)
    title: Mapped[str] = mapped_column(String(200))
    original_filename: Mapped[str] = mapped_column(String(255))
    mime_type: Mapped[str] = mapped_column(String(100))
    file_size: Mapped[int] = mapped_column(Integer)
    sha256_hash: Mapped[str] = mapped_column(String(64), index=True)
    storage_key: Mapped[str] = mapped_column(String(255))
    page_count: Mapped[int] = mapped_column(Integer, default=1)
    category: Mapped[str] = mapped_column(String(60), default="other", index=True)
    category_confidence: Mapped[float] = mapped_column(Float, default=0.0)
    category_confirmed: Mapped[bool] = mapped_column(Boolean, default=False)
    processing_status: Mapped[str] = mapped_column(String(30), default="UPLOADED", index=True)
    processing_error: Mapped[str] = mapped_column(String(400), default="")
    document_date: Mapped[str] = mapped_column(String(60), default="")
    provider_name: Mapped[str] = mapped_column(String(160), default="")
    patient_name_extracted: Mapped[str] = mapped_column(String(120), default="")
    source_channel: Mapped[str] = mapped_column(String(30), default="library")
    consent_granted: Mapped[bool] = mapped_column(Boolean, default=True)
    retention_days: Mapped[int] = mapped_column(Integer, default=365)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    extraction: Mapped["DocumentExtraction | None"] = relationship(
        back_populates="document", cascade="all, delete-orphan", uselist=False
    )
    fields: Mapped[list["DocumentField"]] = relationship(
        back_populates="document", cascade="all, delete-orphan", order_by="DocumentField.id"
    )


class DocumentExtraction(Base):
    __tablename__ = "document_extractions"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    document_id: Mapped[int] = mapped_column(ForeignKey("medical_documents.id", ondelete="CASCADE"), unique=True, index=True)
    schema_type: Mapped[str] = mapped_column(String(60), default="other")
    raw_ocr_text: Mapped[str] = mapped_column(Text, default="")
    pages_json: Mapped[list] = mapped_column(JSON, default=list)
    summary: Mapped[str] = mapped_column(Text, default="")
    warnings: Mapped[list] = mapped_column(JSON, default=list)
    structured_data: Mapped[dict] = mapped_column(JSON, default=dict)
    overall_confidence: Mapped[float] = mapped_column(Float, default=0.0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    document: Mapped[MedicalDocument] = relationship(back_populates="extraction")


class DocumentField(Base):
    __tablename__ = "document_fields"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    document_id: Mapped[int] = mapped_column(ForeignKey("medical_documents.id", ondelete="CASCADE"), index=True)
    field_key: Mapped[str] = mapped_column(String(80))
    field_label: Mapped[str] = mapped_column(String(120))
    original_text: Mapped[str] = mapped_column(String(400))
    normalized_value: Mapped[str] = mapped_column(String(255), default="")
    unit: Mapped[str] = mapped_column(String(40), default="")
    page_number: Mapped[int] = mapped_column(Integer, default=1)
    source_span: Mapped[str] = mapped_column(String(200), default="")
    confidence: Mapped[float] = mapped_column(Float, default=0.0)
    extraction_method: Mapped[str] = mapped_column(String(30), default="explicit")
    validation_status: Mapped[str] = mapped_column(String(30), default="needs_review")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    document: Mapped[MedicalDocument] = relationship(back_populates="fields")


class DocumentAccessLog(Base):
    __tablename__ = "document_access_logs"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    document_id: Mapped[int | None] = mapped_column(ForeignKey("medical_documents.id", ondelete="SET NULL"), nullable=True, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    action: Mapped[str] = mapped_column(String(40), index=True)
    detail: Mapped[str] = mapped_column(String(240), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


class QuestionLibraryEntry(Base):
    __tablename__ = "question_library_entries"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    question_id: Mapped[str] = mapped_column(String(40), unique=True, index=True)
    category: Mapped[str] = mapped_column(String(120), index=True)
    intent: Mapped[str] = mapped_column(String(60), index=True)
    sub_intent: Mapped[str] = mapped_column(String(80), default="")
    question_text: Mapped[str] = mapped_column(Text)
    language: Mapped[str] = mapped_column(String(20), default="en", index=True)
    variations: Mapped[list] = mapped_column(JSON, default=list)
    entities: Mapped[list] = mapped_column(JSON, default=list)
    required_info: Mapped[list] = mapped_column(JSON, default=list)
    optional_info: Mapped[list] = mapped_column(JSON, default=list)
    follow_up_strategy: Mapped[str] = mapped_column(Text, default="")
    expected_outcome: Mapped[str] = mapped_column(Text, default="")
    capability: Mapped[str] = mapped_column(String(80), default="")
    safety_note: Mapped[str] = mapped_column(Text, default="")
    enabled: Mapped[bool] = mapped_column(Boolean, default=True, index=True)
    version_number: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


class QuestionLibraryVersion(Base):
    __tablename__ = "question_library_versions"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    version_number: Mapped[int] = mapped_column(Integer, index=True)
    note: Mapped[str] = mapped_column(String(240), default="")
    created_by_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    snapshot: Mapped[list] = mapped_column(JSON, default=list)
    entry_count: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class QuestionImportLog(Base):
    __tablename__ = "question_import_logs"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    filename: Mapped[str] = mapped_column(String(200), default="")
    file_format: Mapped[str] = mapped_column(String(20), default="json")
    imported_by_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    added_count: Mapped[int] = mapped_column(Integer, default=0)
    skipped_duplicates: Mapped[int] = mapped_column(Integer, default=0)
    error_count: Mapped[int] = mapped_column(Integer, default=0)
    notes: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class QuestionQueryTelemetry(Base):
    __tablename__ = "question_query_telemetry"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    surface: Mapped[str] = mapped_column(String(30), default="guided_assistant", index=True)
    normalized_query: Mapped[str] = mapped_column(String(240), index=True)
    matched_question_id: Mapped[str | None] = mapped_column(String(40), nullable=True)
    matched_intent: Mapped[str] = mapped_column(String(60), default="navigation", index=True)
    similarity_score: Mapped[float] = mapped_column(Float, default=0.0)
    was_recognized: Mapped[bool] = mapped_column(Boolean, default=True, index=True)
    was_resolved: Mapped[bool] = mapped_column(Boolean, default=True)
    count: Mapped[int] = mapped_column(Integer, default=1)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


class MedicalHistoryEntry(Base):
    __tablename__ = "medical_history_entries"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    family_member_id: Mapped[int | None] = mapped_column(ForeignKey("family_members.id", ondelete="CASCADE"), nullable=True, index=True)
    document_id: Mapped[int | None] = mapped_column(ForeignKey("medical_documents.id", ondelete="SET NULL"), nullable=True, index=True)
    entry_type: Mapped[str] = mapped_column(String(40), index=True)  # condition | allergy | diagnosis | prescription | procedure | hospitalisation | test_result | follow_up
    title: Mapped[str] = mapped_column(String(180))
    detail: Mapped[str] = mapped_column(Text, default="")
    recorded_date: Mapped[str] = mapped_column(String(30), default="")
    provider_name: Mapped[str] = mapped_column(String(160), default="")
    source_type: Mapped[str] = mapped_column(String(30), default="user_entered")  # user_entered | ai_extracted | clinician_confirmed
    verified_by_user: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


class Appointment(Base):
    __tablename__ = "appointments"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    family_member_id: Mapped[int | None] = mapped_column(ForeignKey("family_members.id", ondelete="SET NULL"), nullable=True, index=True)
    hospital_id: Mapped[int | None] = mapped_column(ForeignKey("facilities.id", ondelete="SET NULL"), nullable=True, index=True)
    hospital_name: Mapped[str] = mapped_column(String(160), default="")
    doctor_name: Mapped[str] = mapped_column(String(120), default="Consulting Specialist")
    specialty: Mapped[str] = mapped_column(String(80), default="general_medicine")
    preferred_date: Mapped[str] = mapped_column(String(20), index=True)
    preferred_time: Mapped[str] = mapped_column(String(20), default="10:00")
    appointment_type: Mapped[str] = mapped_column(String(30), default="in_person")
    status: Mapped[str] = mapped_column(String(30), default="requested", index=True)  # requested | pending_confirmation | confirmed | rescheduled | cancelled | completed
    booking_mode: Mapped[str] = mapped_column(String(30), default="manual_request")
    idempotency_key: Mapped[str | None] = mapped_column(String(80), nullable=True, index=True)
    preparation_questions: Mapped[list] = mapped_column(JSON, default=list)
    notes: Mapped[str] = mapped_column(Text, default="")
    external_contact: Mapped[str] = mapped_column(String(160), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    reminders: Mapped[list["AppointmentReminder"]] = relationship(back_populates="appointment", cascade="all, delete-orphan")


class AppointmentReminder(Base):
    __tablename__ = "appointment_reminders"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    appointment_id: Mapped[int] = mapped_column(ForeignKey("appointments.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    remind_at: Mapped[str] = mapped_column(String(40), index=True)
    channel: Mapped[str] = mapped_column(String(20), default="in_app")
    status: Mapped[str] = mapped_column(String(20), default="pending", index=True)
    message: Mapped[str] = mapped_column(String(240), default="Upcoming healthcare appointment reminder")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    appointment: Mapped[Appointment] = relationship(back_populates="reminders")


class BloodBank(Base):
    __tablename__ = "blood_banks"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(200), index=True)
    city: Mapped[str] = mapped_column(String(60), index=True)
    area: Mapped[str] = mapped_column(String(120), default="")
    pin_code: Mapped[str] = mapped_column(String(12), default="", index=True)
    address: Mapped[str] = mapped_column(String(320), default="")
    phone: Mapped[str] = mapped_column(String(60), default="")
    operating_hours: Mapped[str] = mapped_column(String(120), default="24x7 (verify by phone)")
    lat: Mapped[float] = mapped_column(Float, default=22.7196)
    lon: Mapped[float] = mapped_column(Float, default=75.8577)
    facility_id: Mapped[int | None] = mapped_column(ForeignKey("facilities.id", ondelete="SET NULL"), nullable=True)
    bank_type: Mapped[str] = mapped_column(String(30), default="hospital_based")
    supported_components: Mapped[list] = mapped_column(JSON, default=lambda: ["whole_blood", "prbc", "platelets", "plasma"])
    license_number: Mapped[str] = mapped_column(String(80), default="")
    source_name: Mapped[str] = mapped_column(String(120), default="TRACE Verified Directory")
    verification_status: Mapped[str] = mapped_column(String(40), default="requires_confirmation", index=True)
    last_verified_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    availability: Mapped[list["BloodAvailabilityRecord"]] = relationship(back_populates="blood_bank", cascade="all, delete-orphan")


class BloodAvailabilityRecord(Base):
    __tablename__ = "blood_availability_records"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    blood_bank_id: Mapped[int] = mapped_column(ForeignKey("blood_banks.id", ondelete="CASCADE"), index=True)
    blood_group: Mapped[str] = mapped_column(String(10), index=True)
    component: Mapped[str] = mapped_column(String(30), default="whole_blood", index=True)
    verification_status: Mapped[str] = mapped_column(String(40), default="requires_confirmation", index=True)
    source_name: Mapped[str] = mapped_column(String(120), default="Direct phone confirmation required")
    units_note: Mapped[str] = mapped_column(String(120), default="Call blood centre to confirm live stock")
    last_verified_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    blood_bank: Mapped[BloodBank] = relationship(back_populates="availability")


class BloodDonorProfile(Base):
    __tablename__ = "blood_donor_profiles"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True, index=True)
    blood_group: Mapped[str] = mapped_column(String(10), index=True)
    city: Mapped[str] = mapped_column(String(60), default="Indore", index=True)
    preferred_areas: Mapped[list] = mapped_column(JSON, default=list)
    phone_masked: Mapped[str] = mapped_column(String(30), default="")
    phone_hash: Mapped[str] = mapped_column(String(128), default="")
    phone_verified: Mapped[bool] = mapped_column(Boolean, default=False)
    available: Mapped[bool] = mapped_column(Boolean, default=True, index=True)
    consent_granted: Mapped[bool] = mapped_column(Boolean, default=True, index=True)
    consent_revoked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    eligibility_ack: Mapped[bool] = mapped_column(Boolean, default=False)
    last_donated_date: Mapped[str] = mapped_column(String(30), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


class BloodRequest(Base):
    __tablename__ = "blood_requests"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    family_member_id: Mapped[int | None] = mapped_column(ForeignKey("family_members.id", ondelete="SET NULL"), nullable=True, index=True)
    blood_group: Mapped[str] = mapped_column(String(10), index=True)
    component: Mapped[str] = mapped_column(String(30), default="whole_blood")
    city: Mapped[str] = mapped_column(String(60), default="Indore", index=True)
    hospital_name: Mapped[str] = mapped_column(String(180), default="")
    required_date: Mapped[str] = mapped_column(String(30), default="")
    urgency: Mapped[str] = mapped_column(String(20), default="urgent", index=True)
    notes: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(40), default="submitted", index=True)
    contacted_banks: Mapped[list] = mapped_column(JSON, default=list)
    idempotency_key: Mapped[str | None] = mapped_column(String(80), nullable=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    responses: Mapped[list["BloodRequestResponse"]] = relationship(back_populates="request", cascade="all, delete-orphan")


class BloodRequestResponse(Base):
    __tablename__ = "blood_request_responses"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    request_id: Mapped[int] = mapped_column(ForeignKey("blood_requests.id", ondelete="CASCADE"), index=True)
    donor_user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    response_status: Mapped[str] = mapped_column(String(30), default="interested")
    note: Mapped[str] = mapped_column(String(300), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    request: Mapped[BloodRequest] = relationship(back_populates="responses")


class BloodAbuseReport(Base):
    __tablename__ = "blood_abuse_reports"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    reporter_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    target_type: Mapped[str] = mapped_column(String(30), default="request")
    target_id: Mapped[int] = mapped_column(Integer, default=0)
    reason: Mapped[str] = mapped_column(String(300), default="")
    status: Mapped[str] = mapped_column(String(30), default="open", index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class HealthcareContext(Base):
    __tablename__ = "healthcare_contexts"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True, index=True)
    conversation_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    task_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    user_objective: Mapped[str] = mapped_column(String(400), default="")
    intent: Mapped[str] = mapped_column(String(60), default="")
    sub_intent: Mapped[str] = mapped_column(String(80), default="")
    city: Mapped[str] = mapped_column(String(60), default="")
    locality: Mapped[str] = mapped_column(String(120), default="")
    specialty: Mapped[str] = mapped_column(String(80), default="")
    condition: Mapped[str] = mapped_column(String(160), default="")
    treatment: Mapped[str] = mapped_column(String(80), default="")
    procedure: Mapped[str] = mapped_column(String(120), default="")
    selected_hospital_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    selected_hospital_name: Mapped[str] = mapped_column(String(180), default="")
    selected_doctor: Mapped[str] = mapped_column(String(120), default="")
    selected_diagnostic_centre: Mapped[str] = mapped_column(String(160), default="")
    selected_family_member_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    budget: Mapped[int | None] = mapped_column(Integer, nullable=True)
    insurance_information: Mapped[str] = mapped_column(String(200), default="")
    previously_provided_answers: Mapped[dict] = mapped_column(JSON, default=dict)
    pending_information: Mapped[list] = mapped_column(JSON, default=list)
    workflow_stage: Mapped[str] = mapped_column(String(60), default="idle")
    provenance: Mapped[dict] = mapped_column(JSON, default=dict)
    task_history: Mapped[list] = mapped_column(JSON, default=list)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)
