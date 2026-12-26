# Alaga Counseling Booking Platform

Counseling session booking platform with a FastAPI backend (`backend/`) and Next.js App Router frontend (`frontend-landing/`).

## Structure

- `backend/` — FastAPI async API (SQLAlchemy, Alembic, Celery, Google Calendar & Gmail integration, manual payment proof & verification).
- `frontend-landing/` — Next.js 16 + React 19 + Tailwind CSS frontend for clients, counselors, and admins.

## Local Setup

### Backend (`backend/`)

```bash
cd backend
cp .env.example .env   # Fill in required values
uv sync
uv run alembic upgrade head
uv run uvicorn app.main:app --reload
```

### Frontend (`frontend-landing/`)

```bash
cd frontend-landing
cp .env.example .env.local
npm ci
npm run dev
```

## Production Deployment

### Backend (Render)

- **Build command:** `uv sync --frozen --no-dev`
- **Pre-deploy command:** `uv run --no-sync alembic upgrade head`
- **Web start command:** `uv run --no-sync uvicorn app.main:app --host 0.0.0.0 --port $PORT --proxy-headers --forwarded-allow-ips='*'`
- **Celery worker:** `uv run --no-sync celery -A app.celery_app worker --loglevel=info --concurrency=2 --max-tasks-per-child=200`
- **Celery beat (single instance only):** `uv run --no-sync celery -A app.celery_app beat --loglevel=info --schedule=/tmp/celerybeat-schedule`

Required production environment variables:

- **Backend:** `DATABASE_URL`, `JWT_SECRET` (>= 32 random chars), `ENCRYPTION_KEY` (>= 32 random chars), `FRONTEND_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, `RECAPTCHA_SECRET_KEY`, `REDIS_URL`, `ENVIRONMENT=production`.
- **Optional backend:** `CORS_ORIGINS`, `ADMIN_EMAIL`, `SESSION_HOURLY_RATE` (default `1500.0`), `SENTRY_DSN`, `SENTRY_ENVIRONMENT`, `TRUSTED_PROXY_HOPS` (default `1`).
- **Frontend (Vercel):** `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_RECAPTCHA_SITE_KEY`.
- **Optional frontend:** `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_ENVIRONMENT`, `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT`.
- **GitHub Actions keep-alive:** `RENDER_BACKEND_URL`.

Note: commit `backend/alembic.ini` and `backend/alembic/versions/h8b9c0d1e2f3_sync_missing_counselor_and_contact_columns.py` before deploying from Git.

## Verification

```bash
# Backend tests, lint & migration head
cd backend && uv run pytest -v && uv run ruff check . && uv run alembic heads

# Frontend lint, typecheck & production build
cd frontend-landing && npm run lint && npx tsc --noEmit && npm run build
```
