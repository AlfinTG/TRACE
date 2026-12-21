# TRACE — Security & Production Readiness Audit Report

- **Branch**: `security/production-readiness` (branched from `main` at `b2b54dd`)
- **Baseline Verification**: `28 passed` (`pytest -q`), `tsc -b && vite build` (0 errors)
- **Final Verification**: `33 passed` (`pytest -v`), `tsc -b && vite build` (0 errors)

---

## 1. Work Package Summary (WP-01 – WP-08)

| Work Package | Priority | Status | Evidence Summary |
|---|---|---|---|
| **WP-01** Authentication & authorization | P0 | **Verified & Hardened** | PBKDF2-SHA256 (`310,000` iters), `HttpOnly`/`SameSite=Lax` cookies, server-side role guards (`require_user`, `require_staff_or_admin`, `require_admin`), password strength validator (`F-05`), and failed-login audit logging (`F-03`). |
| **WP-02** Patient & family data isolation | P0 | **Verified** | Owner-scoped queries across `HealthProfile`, `FamilyMember`, `ShortlistItem`, `CarePlan`, `TreatmentJourney`, `MedicalDocument`, `SchemeEligibilityAssessment`, and `AgentSession/Task`. Public `/api/shared/compare/{token}` excludes PII. |
| **WP-03** API security & validation | P0 | **Verified & Hardened** | Added sliding-window rate limiting (`F-01`), 12 MB request size cap (`F-03`), restricted CORS methods/headers + Origin check (`F-04`), and global 500 handler masking stack traces. |
| **WP-04** Medical documents & file uploads | P0 | **Verified & Hardened** | `MedicalDocument` uses Fernet encryption at rest, magic-byte/MIME validation, active-content scanning, SHA-256 dedup, and short-lived HMAC URLs. Hardened `journeys.py` upload with magic-byte checks + `Cache-Control: private, no-store` (`F-02`). |
| **WP-05** AI assistant, RAG & medical safety | P0 | **Verified** | Prompt-injection screening (`detect_prompt_injection`), emergency-first escalation, user-scoped `MedicalDocument` retrieval, and non-diagnostic disclaimers. |
| **WP-06** Database, migrations, backup & recovery | P0 | **Verified** | Idempotent `init_db()` additive migrations, `.gitignore` excludes `server/trace.db`, `server/uploads/`, `.env`. Clean DB & SQLite online backup/restore tested in `test_clean_db_migration_and_sqlite_backup_restore`. |
| **WP-07** Frontend protected workflows | P1 | **Verified** | `sw.js` caches only public `/api/stats`, `/api/hospitals`, `/api/treatments`, `/api/areas`; skips all authenticated `/api/` routes. Logout clears `AgentSession` + `sessionStorage`. |
| **WP-08** Logging, audit trail & operational readiness | P1 | **Verified & Hardened** | `AdminAuditLog` & `DocumentAccessLog` omit passwords/tokens/medical text. Redacted email/phone PII from `GET /api/admin/analytics` (`F-06`). |

---

## 2. Findings Register

### F-01 — Missing Rate Limiting on Auth, Assistant, Upload, and Cost/Report Endpoints
- **Severity**: High (P0/WP-03)
- **Affected Files**: `server/app/routers/auth.py`, `assistant.py`, `agent.py`, `documents.py`, `reports.py`, `billcheck.py`
- **Evidence**: No rate limiting existed; repeated `/api/auth/login` or expensive endpoint calls were unbounded.
- **Fix Applied**: Created `server/app/rate_limit.py` (per-IP sliding-window dependency returning `429` + `Retry-After`) and applied limits to login (`20/min`), register (`10/min`), assistant chat (`40/min`), agent message (`30/min`), document upload (`20/min`), document Q&A (`30/min`), report read/summarize (`30/min`), and bill-check (`30/min`).
- **Regression Test**: `test_weak_password_rate_limit_and_failed_login_audit` in `server/tests/test_security_audit.py`
- **Status**: **Fixed & Verified**

### F-02 — Journey Document Upload Lacked Magic-Byte Signature & Active-Content Checks
- **Severity**: High (P0/WP-04)
- **Affected File**: `server/app/routers/journeys.py` (`upload_document`, `download_document`)
- **Evidence**: Only filename extension and base64 decoding were validated; spoofed `.pdf` files containing `<script>` or non-PDF bytes were accepted.
- **Fix Applied**: Added magic-byte verification for `.pdf`, `.jpg`/`.jpeg`, `.png`, active-content rejection (`/JavaScript`, `<script`, `MZ\x90\x00`), and `Cache-Control: private, no-store` on downloads.
- **Regression Test**: `test_journey_upload_magic_bytes_and_analytics_pii_redaction`
- **Status**: **Fixed & Verified**

### F-03 — Missing Failed-Login Audit Logging & Global Request Body Size Guard
- **Severity**: High (P0/WP-01, WP-03, WP-08)
- **Affected Files**: `server/app/routers/auth.py`, `server/app/main.py`
- **Evidence**: Failed logins returned `401` with no audit trail; no middleware guarded `Content-Length`.
- **Fix Applied**: Logged failed login attempts to `AdminAuditLog` (`modified_table="auth"`, `operation="login_failed"`, no passwords stored) and added `MAX_REQUEST_BODY_BYTES` (12 MB) `413` guard in `main.py`.
- **Regression Test**: `test_weak_password_rate_limit_and_failed_login_audit`, `test_security_headers_cors_csrf_and_size_guard`
- **Status**: **Fixed & Verified**

### F-04 — Overly Broad CORS Methods/Headers & Missing Origin Check on State-Changing Requests
- **Severity**: Medium (P1/WP-03)
- **Affected File**: `server/app/main.py`
- **Evidence**: CORS allowed `methods=["*"]` and `headers=["*"]`; unsafe requests with foreign `Origin` headers were not explicitly rejected in middleware.
- **Fix Applied**: Restricted CORS `allow_methods` and `allow_headers` and added untrusted-`Origin` rejection (`403`) on `POST`/`PUT`/`PATCH`/`DELETE`.
- **Regression Test**: `test_security_headers_cors_csrf_and_size_guard`
- **Status**: **Fixed & Verified**

### F-05 — Weak Password Policy on Account Registration
- **Severity**: Medium (P1/WP-01)
- **Affected File**: `server/app/routers/auth.py` (`RegisterIn`)
- **Evidence**: Numeric-only passwords such as `"12345678"` passed `min_length=8`.
- **Fix Applied**: Added Pydantic `field_validator` requiring at least one letter and one digit.
- **Regression Test**: `test_weak_password_rate_limit_and_failed_login_audit`
- **Status**: **Fixed & Verified**

### F-06 — Unredacted Free-Text Queries in Admin Analytics
- **Severity**: Medium (P1/WP-02, WP-08)
- **Affected File**: `server/app/routers/admin.py` (`admin_analytics`)
- **Evidence**: `low_confidence_queries` and `negative_feedback` returned raw `TriageLog.query` / `question` text, potentially exposing phone numbers or emails.
- **Fix Applied**: Added regex redaction (`[email]`, `[phone]`) and 160-char truncation.
- **Regression Test**: `test_journey_upload_magic_bytes_and_analytics_pii_redaction`
- **Status**: **Fixed & Verified**

---

## 3. End-to-End Integration Journey Verification (13 Steps)

Executed via `test_full_13_step_e2e_patient_journey`, `test_documents.py`, `test_agent.py`, and `sw.js` inspection:

| Step | Flow | Verification Result |
|---|---|---|
| 1 | Register, login, logout, session expiry | **PASS** (cookie auth, logout closes `AgentSession` & clears session) |
| 2 | Complete patient profile | **PASS** (`PUT /api/profile` persists consent, age, city) |
| 3 | Search hospitals | **PASS** (`GET /api/hospitals?city=indore` returns indexed facilities) |
| 4 | Compare hospitals | **PASS** (`POST /api/compare` returns side-by-side comparison) |
| 5 | Save/remove shortlist | **PASS** (Patient 2 cannot see Patient 1's shortlist) |
| 6 | Create/share care plan & comparison | **PASS** (Shared token excludes PII such as `email`) |
| 7 | Use assistant | **PASS** (Non-emergency triage + citations; AI Coordinator isolated per user) |
| 8 | Upload/read report | **PASS** (`test_documents.py` + `POST /api/reports/read`) |
| 9 | Check a bill | **PASS** (`POST /api/bill-check` returns benchmark verdict) |
| 10 | Emergency screening | **PASS** (Red-flag chest pain escalates with `emergency=True`) |
| 11 | Family profiles | **PASS** (Cross-account delete returns `404`) |
| 12 | Admin & audit views | **PASS** (Patient role receives `403` on `/api/admin/audit-logs`) |
| 13 | Offline/reconnect (`sw.js`) | **PASS** (`sw.js` caches only public discovery routes, skips all private `/api/` routes) |

---

## 4. Production Environment Checklist & Backup/Restore Runbook

### Required Production Environment Variables
- `DATABASE_URL`: PostgreSQL connection string (`postgresql://...`) in production.
- `TRACE_COOKIE_SECURE=true`: Enforce `Secure` flag on session cookies over HTTPS.
- `TRACE_CORS_ORIGINS`: Exact comma-separated HTTPS origin(s) (e.g., `https://trace.example.com`).
- `TRACE_DOC_ENCRYPTION_KEY`: 32-byte URL-safe base64 Fernet key stored in secret manager (do not rely on local `.doc_key` in ephemeral containers).
- `TRACE_DOC_SIGNING_SECRET`: Dedicated HMAC secret for short-lived document preview tokens.
- `TRACE_DEMO_PATIENT_PASSWORD` / `TRACE_DEMO_ADMIN_PASSWORD`: Override or disable demo accounts (`TRACE_SEED_ON_START=0`) in production.

### Backup & Restore Runbook
- **SQLite (Dev / Single-node)**:
  - Backup (online hot copy): `python -c "import sqlite3; s=sqlite3.connect('server/trace.db'); d=sqlite3.connect('backup.db'); s.backup(d); d.close(); s.close()"`
  - Restore: Stop API process, verify integrity (`PRAGMA integrity_check;`), copy `backup.db` to `server/trace.db`, restart API.
- **PostgreSQL (Production)**:
  - Daily automated `pg_dump -Fc` encrypted at rest + point-in-time recovery (PITR) WAL archiving; test restore quarterly to staging.
- **Known Limitations**:
  - In-memory rate limiter (`server/app/rate_limit.py`) is per-process; use Redis-backed rate limiting when scaling horizontally across multiple workers/replicas.
