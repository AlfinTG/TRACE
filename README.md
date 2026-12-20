# TRACE - Treatment Rate And Cost Estimator

Tagline: "Know the cost before you go."

TRACE is a healthcare navigator and cost estimator for Indore and Bhopal. It suggests a specialty from symptoms, estimates an indicative cost range for common treatments, discovers hospitals, compares options, checks a hospital quote, reads a pasted lab report in plain words, and helps plan care. All prices and reports are synthetic sample data anchored to public Indian rate schemes. Estimates are indicative and are not hospital quotes or medical advice.

## Demo accounts

- Patient: patient@trace.demo / TracePatient#2026
- Admin: admin@trace.demo / TraceAdmin#2026

## Local setup

Backend:

```bash
cd server
python -m venv .venv
.venv/bin/pip install -r requirements.txt
../.venv/bin/python -m ai.train
../.venv/bin/python -m app.seed
../.venv/bin/python -m uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Frontend:

```bash
cd web
npm install
npm run dev
```

Open http://localhost:3000. The frontend proxies /api to the backend on port 8000.

Tests:

```bash
cd server && ../.venv/bin/python -m pytest
cd web && npm run test && npm run build
```

## Data honesty

- Facility names are real public names used as sample listings.
- Coordinates are approximate.
- Sample prices are synthetic estimates from a trained model anchored to PM-JAY Health Benefit Package 2022 and CGHS rate lists, then adjusted by city, hospital type, room class, and a sample facility price index.
- Report reader values use generic adult reference ranges on synthetic reports.
- Nothing in TRACE is a diagnosis, a hospital quote, or a bill.

## Architecture

- server/ai: self-contained Python package with trained scikit-learn models and rule-based helpers.
- server/app: FastAPI app, SQLAlchemy models, auth, routes, seed data.
- web: React + Vite + TypeScript PWA.
- data: seed data, training rows, sources.
- scripts: training entry point.
- docs: model card, sources, architecture.

## API

Auth: POST /api/auth/register, POST /api/auth/login, POST /api/auth/logout, GET /api/auth/me.

Assistant: POST /api/assistant/chat.

Meta: GET /api/health, GET /api/treatments, GET /api/cities, GET /api/stats, GET /api/sources, GET /api/model-card.

Estimate and compare: POST /api/estimate, POST /api/compare.

Hospitals: GET /api/hospitals, GET /api/hospitals/{id}.

Bill Check: POST /api/bill-check.

Plans: GET/POST /api/plans, GET/PATCH/DELETE /api/plans/{id}, POST /api/plans/{id}/expenses, GET /api/plans/{id}/calendar.ics.

Profile: GET/PUT/DELETE /api/profile.

Reports: POST /api/reports/summarize, GET /api/reports/samples.

Admin: GET /api/admin/stats, GET/POST/PUT/DELETE /api/admin/facilities, POST /api/admin/facilities/{id}/prices, DELETE /api/admin/prices/{id}.

## Deployment

Render builds this as one service: install Python dependencies, train the models, install Node dependencies, build the web app, then run uvicorn from server/. The built web app is served by FastAPI. See render.yaml.
