# Architecture

TRACE is one repository with three tracks.

- server/ai: self-contained Python package. Trained scikit-learn models, Bill Check, and report reader. No backend dependency.
- server/app: FastAPI application. SQLAlchemy models, auth with session cookies, REST routes, seed command, admin tools. Imports server/ai.
- web: React + Vite + TypeScript PWA. No UI framework. Leaflet + OpenStreetMap for maps.
- data: treatments, facilities, areas, symptoms, cost training rows, sources, sample reports.
- scripts: training entry point used by local setup and Render builds.

Runtime flow:

1. FastAPI starts, ensures models are trained, creates tables, and seeds demo data.
2. The built web app is served from web/dist by FastAPI.
3. The frontend calls /api/*.
4. Estimates use a trained Random Forest model and itemized anchors.
5. Triage uses TF-IDF + logistic regression after safety rules.

Deployment is a single Render web service. See render.yaml.