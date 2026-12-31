# Agent Instructions

## Project

RahYab is a lost-and-found case management application. Passengers report missing items; support agents review cases and driver reports, reserve items, and record handover.

Read the relevant documents before changing code:

- `docs/API_CONTRACT.md`
- `docs/ERD.md`
- `docs/TEAM_OWNERSHIP.md`
- `docs/ARCHITECTURE.md`
- `docs/REQUIREMENTS_MATRIX.md`
- `docs/CONCURRENCY_AND_IDEMPOTENCY.md` for state-changing workflows

If documentation and code disagree, report the discrepancy and coordinate contract changes. Do not silently introduce incompatible behavior.

## Workflow

- At the start of every task that changes files, follow the `git-flow` skill (`.agents/skills/git-flow/SKILL.md`): `git checkout develop`, `git pull`, then create a task branch per `docs/GIT_WORKFLOW.md` before editing.

## Stack and structure

- Frontend: React, TypeScript, Vite, Tailwind CSS, RTK Query
- Backend: FastAPI, Pydantic, SQLAlchemy Async, PostgreSQL, Alembic
- Keep feature-specific UI in `frontend/src/features/`.
- Keep route handlers thin; put business rules and transaction boundaries in backend services.
- Prefer existing project conventions and avoid unnecessary dependencies or abstractions.

## Business rules

### Access and privacy

- Authenticate and authorize every protected request in the backend.
- Passengers may access only their own trips, cases, and public messages.
- Only the currently assigned support agent may reply to a passenger, reserve for that case, cancel its reservation, hand over its item, or close the case.
- Support-only internal notes and driver-only private markers must never be exposed to passengers or sent to the AI provider.
- Never rely on frontend visibility or disabled controls as authorization.

### Cases and messages

- A case belongs to one passenger and one of that passenger's trips.
- A case has at most one current support agent. Concurrent claims must have exactly one winner.
- Assignment changes preserve the case's messages and history and record actor and time.
- Repeated requests with the same client message ID create one message and must not trigger duplicate AI work. A new ID means a new message.
- Retrying AI after the passenger message was accepted must not insert that question again.
- Passenger reports remain saved when AI fails. Interrupted AI output is incomplete, not a completed answer.
- Claiming a case stops its active assistant stream; late AI output must not become a completed reply.
- AI prompts contain only public messages from that case. New messages make prior summaries stale; late summary output must not overwrite agent edits.
- Closing without handover requires a reason and releases any active reservation.

### Found items, reservations, and handover

- A driver report is distinct from the physical item; multiple reports may refer to one item.
- Every driver report has its own tracking code. Similarity alone never authorizes merging.
- Preserve report codes and history after an authorized merge. Conflicting active reservations prevent merging.
- A physical item and a case may each have at most one active reservation.
- Reservation requires a reason and must be concurrency-safe at the database level.
- Cancellation requires a reason and targets a specific reservation. Replaying an old cancellation must not affect a newer reservation.
- Only an actively reserved item may be handed over. A delivered item cannot be reserved or delivered again.
- Handover atomically updates reservation, item, case, history, and passenger-visible confirmation. Replays must not duplicate history or messages.
- Record actor and timestamp for assignment, reservation, cancellation, handover, and closure events.

### Project-specific acceptance constraints

- Seed data includes two passengers, two agents, same-vehicle trips at 19:24 and 19:51, one different-vehicle trip per passenger, four independent chats, and one additional case.
- Support queues include waiting-for-agent, assigned-to-me, and closed; agents can search tracking codes and filter by item type.
- Two open browsers reflect message and assignment changes within two seconds without manual refresh; support drafts survive updates.
- Offline mock mode needs no internet or API key, streams four independent chats in about four seconds, and can be interrupted after chunk two.
- Summary input is capped at 180 estimated tokens including the system prompt. Use the brief's estimator and preserve an early distinguishing detail plus the latest correction.
- Record per-chat first-delta latency, total duration, request count, and estimated input/output tokens.
- Delivery includes actual test results, runtime versions, test-account and setup/seed/reset/mock instructions, and a handover architecture diagram. Never invent results.

## API and database

- Treat `docs/API_CONTRACT.md` as the shared contract. Update it when paths, schemas, enums, or error behavior change.
- Add an Alembic migration for every schema change; do not rewrite an applied migration.
- Use database constraints and transactions for invariants that must hold under concurrent requests.
- Do not keep a database transaction open while waiting for or streaming an AI response.
- Preserve existing data; destructive schema or data changes require explicit approval.
- Use `docs/REQUIREMENTS_MATRIX.md` to trace implementation work to the supplied project brief. A documented plan or existing model is not proof that a requirement is implemented.

## Frontend and workflow

- Handle loading, empty, success, and error states in data-driven views.
- Preserve drafts per signed-in account and case where appropriate.
- Render Markdown without executing embedded HTML.
- Do not commit secrets, `.env` files, virtual environments, or `node_modules`.
- Use focused branches and coordinate shared API, model, and migration changes with the designated owner.
- Update relevant documentation and report changed files, decisions, and anything not verified.
- Never claim checks passed unless they were actually run.
