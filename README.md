# RahYab Starter
Monorepo starter: React + TypeScript + Vite, FastAPI, PostgreSQL, SQLAlchemy Async, Alembic.

## Requirements
Python 3.12+, Node 20+, npm, Docker Desktop.

## Setup
1. Copy root `.env.example` to `.env`.
2. Start database: `docker compose up -d db`
3. Backend:
   - `cd backend`
   - Windows: `py -3.12 -m venv .venv` then ` .\.venv\Scripts\Activate.ps1`
   - macOS/Linux: `python3.12 -m venv .venv` then `source .venv/bin/activate`
   - `pip install -r requirements.txt`
   - Copy `backend/.env.example` to `backend/.env`
   - `uvicorn app.main:app --reload`
4. Frontend, in another terminal:
   - `cd frontend`
   - Copy `.env.example` to `.env`
   - `npm install`
   - `npm run dev`

URLs: frontend http://localhost:5173, backend http://localhost:8000, Swagger http://localhost:8000/docs.

## Migrations
After models are added: `cd backend`, `alembic revision --autogenerate -m "message"` then `alembic upgrade head`.

Read `AGENTS.md` and `docs/README.md` before coding. `docs/API_CONTRACT.md` and `docs/ERD.md` describe the agreed target and current starter schema; check implementation status before relying on an endpoint. This is a runnable foundation; business endpoints, auth, AI, SSE, matching and reservation logic are intentionally left to the team.

The project brief's implementation traceability is in `docs/REQUIREMENTS_MATRIX.md`. Before final delivery, update this README with team member names, actual test-account credentials, runtime versions, migration/seed/reset and mock-mode commands, and the implemented handover path with actual module/function names. Include the chosen architecture alternative and a test result that was actually run; do not treat the planned design in `docs/ARCHITECTURE.md` as implemented code.

