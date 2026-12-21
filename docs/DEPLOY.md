# TRACE Deploy Checklist for Render

## One time setup

1. Create a Render Web Service from this repository. Pick the branch to deploy. Use the backup branch only for the private build.
2. Runtime Python 3.12.0.
3. Build command: `pip install -r server/requirements.txt && python scripts/train_models.py && cd web && npm install && npm run build`
4. Start command: `cd server && uvicorn app.main:app --host 0.0.0.0 --port $PORT`
5. Health check path: `/api/health`

## Environment variables

| Key | Value |
|---|---|
| TRACE_SEED_ON_START | 1 for a demo deploy, 0 for real data |
| TRACE_COOKIE_SECURE | true |
| TRACE_CORS_ORIGINS | the exact public URL of the web app, for example https://trace-cqr1.onrender.com |
| TRACE_SESSION_DAYS | 14 |
| PYTHON_VERSION | 3.12.0 |
| DATABASE_URL | a Postgres URL for real use. Empty uses the local file. |

Never put a real password in the repository. Set secrets in the Render dashboard only.

## After each deploy

1. Open `/api/health` and check it answers ok.
2. Open the landing page and one plan page at 390 wide and at 1280 wide.
3. Sign in as the demo patient and save one plan.
4. Sign in as admin and open the admin tabs.
5. Check the browser console for errors.

## Before selling

- Change the demo passwords or turn off the seed accounts.
- Point CORS at the real domain only.
- Turn on database backups.
