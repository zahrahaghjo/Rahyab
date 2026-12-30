# RahYab — Lost and Found Case Management

RahYab is a team project for managing passenger lost-item cases. Passengers report a missing item against a trip; support agents review the conversation and driver reports, reserve a matching physical item, and record handover. The key correctness requirement is that one physical item cannot be reserved for two cases.

> **Current status on `develop`:** this is beyond the starter-schema stage. The backend contains implemented auth, trips, passenger case/chat, AI summary, found-item/report/merge/match, and reservation/handover modules. This does **not** mean the project brief is fully implemented: the support dashboard still uses fixtures for its case workflows, the full required seed is missing, and the realtime cross-browser update requirement is not integrated on `develop`. See the source and `docs/TEST_PLAN.md`; `RESULTS.md` remains the place for verified acceptance outcomes.

## Documentation

- [`AGENTS.md`](AGENTS.md) — coding-agent rules and business constraints
- [`docs/README.md`](docs/README.md) — documentation index
- [`docs/PROJECT_BRIEF.md`](docs/PROJECT_BRIEF.md) — project scope
- [`docs/REQUIREMENTS_MATRIX.md`](docs/REQUIREMENTS_MATRIX.md) — traceability to the supplied project brief
- [`docs/API_CONTRACT.md`](docs/API_CONTRACT.md) — shared HTTP/SSE contract; target-only behavior is labeled
- [`docs/ERD.md`](docs/ERD.md) — current models and recommended schema gaps
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — architecture and transaction decisions
- [`docs/MODULE_MAP.md`](docs/MODULE_MAP.md) — module boundaries and ownership
- [`docs/BACKLOG.md`](docs/BACKLOG.md) — implementation tasks and dependencies
- [`docs/STATE_MACHINES.md`](docs/STATE_MACHINES.md) — case, item, reservation, stream, and summary transitions
- [`docs/CONCURRENCY_AND_IDEMPOTENCY.md`](docs/CONCURRENCY_AND_IDEMPOTENCY.md) — retry and concurrent-write rules
- [`docs/TEST_PLAN.md`](docs/TEST_PLAN.md) — acceptance scenarios
- [`RESULTS.md`](RESULTS.md) — delivery test report template; fill with actual results only

## Technology

- Frontend: React, TypeScript, Vite, Tailwind CSS, RTK Query
- Backend: Python 3.12+, FastAPI, Pydantic, SQLAlchemy Async
- Database: PostgreSQL 16, Alembic
- Frontend runtime: Node.js 20+ and npm

## Local setup

Requirements: Python 3.12+, Node.js 20+, npm, Docker Desktop.

1. From the repository root, copy `.env.example` to `.env`.
2. Start PostgreSQL:

   ```bash
   docker compose up -d db
   ```

3. Set up and start the backend:

   ```bash
   cd backend
   ```

   Windows PowerShell:

   ```powershell
   py -3.12 -m venv .venv
   .\.venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   Copy-Item .env.example .env
   alembic upgrade head
   uvicorn app.main:app --reload
   ```

   macOS/Linux:

   ```bash
   python3.12 -m venv .venv
   source .venv/bin/activate
   pip install -r requirements.txt
   cp .env.example .env
   alembic upgrade head
   uvicorn app.main:app --reload
   ```

4. In another terminal, start the frontend:

   ```bash
   cd frontend
   ```

   Copy `.env.example` to `.env`, then run:

   ```bash
   npm install
   npm run dev
   ```

Available URLs:

- Frontend: http://localhost:5173
- Backend health: http://localhost:8000/health
- API health: http://localhost:8000/api/v1/health
- FastAPI Swagger UI: http://localhost:8000/docs

## Backend development checks

Install backend development tools from the repository root:

```bash
pip install -r backend/requirements-dev.txt
```

Run Python linting, formatting checks, and the current offline tests from the repository root:

```bash
ruff check backend tests
ruff format --check backend/app/core tests
pytest
```

Pytest discovers tests under `tests/`; `pyproject.toml` configures the backend import path and asyncio mode. Tests for database-dependent behavior must use the configured test database and must not point at a developer's data.

## Migrations and seed data

The Alembic revision chain builds the current schema; apply all revisions from `backend/` with:

```bash
alembic upgrade head
```

Create a new migration after an agreed model change with:

```bash
alembic revision --autogenerate -m "describe_change"
alembic upgrade head
```

**Temporary test seed:** after applying migrations, run this from `backend/`:

```bash
python seed.py
```

Temporary local test account:

- Username: `test-passenger`
- Password: `test-passenger-password`
- Role: `passenger`

The seed is idempotent and resets the temporary account's password and role when run again. It also seeds one vehicle and two sample trips for `test-passenger`: one completed trip and one active trip. The full seed (two passengers, two support agents, same-vehicle trips at 19:24 and 19:51, another-vehicle trip for each passenger, four independent chats, and one additional case) is still not implemented.

## Architecture

The target is a modular monolith: one React frontend, one FastAPI backend, and one PostgreSQL database. Backend services own authorization and transaction boundaries. AI generation uses POST/SSE; support-panel updates must meet the brief's two-second cross-browser requirement and preserve drafts.

```mermaid
flowchart TD
    Passenger[Passenger and support-agent UI]
    Web[React features and RTK Query]
    API[FastAPI routers and Pydantic schemas]
    Auth[JWT authentication and record authorization]
    Cases[Cases and chat services]
    Items[Found items and report matching]
    Reservations[Reservation and handover service]
    DB[(PostgreSQL)]
    AI[Async AI provider or offline mock]
    Passenger --> Web --> API --> Auth
    Auth --> Cases
    Auth --> Items
    Auth --> Reservations
    Cases <--> DB
    Items <--> DB
    Reservations <--> DB
    Cases --> AI
    AI -->|SSE| Web
```

The diagram shows the current modular-monolith shape, not proof that every UI flow is connected. In particular, the support dashboard's case workflows are fixture-backed on `develop`, and no realtime event stream is wired into the application there. The backend handover transaction is owned by `backend/app/modules/reservations/service.py`; it coordinates reservation, item, case, history, and the passenger-visible confirmation. The modular monolith keeps this work within one database transaction. See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the design rationale.

## Trello workstreams

Recommended dependency order for the six-person team:

1. **Project Foundation & Architecture:** settle API contract, ERD, state names, module boundaries, and environment setup before parallel feature work.
2. **Authentication & User Management:** password hashing, login/logout, JWT, role/ownership checks, and account-scoped drafts.
3. **Trips & Passenger Case Management:** passenger-owned trip selection, case tracking code, initial message, and case status/responder display.
4. **Support Dashboard & Case Handling:** queues, search/filter, internal notes, atomic claim/reassignment, and current-agent reply authorization.
5. **AI Assistant & Conversation Summarization:** offline mock first, SSE, cancellation/retry, exact token budget, stale summary and review.
6. **Lost Items & Driver Reports Management:** tracking codes, private marker controls, editable reports, and explainable matches.
7. **Reservation & Delivery Management:** reasoned reserve/cancel, active-reservation uniqueness, and atomic idempotent handover.
8. **Duplicate Driver Reports & Item Merging:** canonical physical-item identity, alias lookup, conflict checks, and history preservation.
9. **Real-Time Case Updates:** two-browser updates within two seconds, stale-response protection, reconnect deduplication, and draft preservation.
10. **Concurrency, Reliability & Recovery:** transaction failures, lost responses/retries, stream interruptions, and backend restart behavior.
11. **Testing, Documentation & Final Delivery:** offline pytest/API/database scenarios, four-chat metrics, and delivery archive.

Use [`docs/BACKLOG.md`](docs/BACKLOG.md) for task dependencies and [`docs/TEAM_OWNERSHIP.md`](docs/TEAM_OWNERSHIP.md) for the proposed six-person ownership split. Confirm named owners and acceptance criteria in Trello. Keep AI streaming separate from support-panel update transport.

## Required business invariants

- A passenger can read and act only on their own cases and trips.
- Only the current support agent can reply or perform reservation, cancellation, handover, and closure actions for a case.
- Internal notes and driver private markers are never exposed to passengers or included in AI prompts.
- Concurrent case claims have one winner; a physical item has at most one active reservation.
- Replaying a message or operation with the same idempotency identity does not repeat side effects.
- A stale cancellation cannot cancel a newer reservation.
- Handover is all-or-nothing and a retry after a lost response creates exactly one history record and one passenger confirmation.
- Tests run without internet or real model credentials using a deterministic backend mock.

See [`docs/CONCURRENCY_AND_IDEMPOTENCY.md`](docs/CONCURRENCY_AND_IDEMPOTENCY.md) for details.

## Tests and final delivery

The required acceptance scenarios and database assertions are listed in [`docs/TEST_PLAN.md`](docs/TEST_PLAN.md). The repository has backend and AI tests, but that alone does not establish that every brief acceptance scenario is implemented or passing. The required full seed workflow is not yet present. Add tests that issue overlapping requests for concurrency cases and verify persisted database state, not only HTTP responses.

Before final submission:

- Update this README with team member names, actual test accounts, exact seed/reset/mock/test commands, and supported runtime versions.
- Replace the architecture placeholders with actual module and function names and include one actually executed test result supporting the design choice.
- Fill root `RESULTS.md` with expected and actual results, plus first-delta latency, total time, AI request count, and input/output token estimates for each of four concurrent chats.
- Deliver the source ZIP with an empty-database startup path and no `.env`, real API keys, virtual environments, or `node_modules`.

Never report a test as passing unless it was run.
