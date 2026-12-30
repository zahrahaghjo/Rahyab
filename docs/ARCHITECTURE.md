# Application architecture

## Shape

Use a modular monolith for the project: one React application, one FastAPI application, and one PostgreSQL database. Keep domain boundaries in code without introducing service-to-service infrastructure.

```mermaid
flowchart TD
    Browser[React UI]
    Client[RTK Query and per-user drafts]
    API[FastAPI routers and Pydantic schemas]
    Auth[Authentication and authorization]
    Services[Domain services and transaction boundaries]
    DB[(PostgreSQL)]
    AI[Async AI provider or deterministic mock]
    Browser --> Client --> API --> Auth --> Services
    Services <--> DB
    Services --> AI
    AI -->|SSE response| Browser
```

## Backend request path

1. A router validates transport input and obtains the authenticated principal and database session.
2. Authorization checks role, ownership, and current assignment before returning private data or changing state.
3. A service applies domain rules and performs related state changes in a single transaction.
4. Pydantic response schemas expose only fields allowed for the requesting role.
5. Exceptions map to the documented error envelope.

Routers should not contain multi-step business logic. Database transactions must not remain open while calling an AI provider or sending a stream.

## Frontend request path

Feature pages and components call RTK Query endpoints through `src/api/`. Shared auth state and API configuration live under `src/app/`. Drafts are client-side and scoped to the signed-in user and case. Responses with older server revisions must not replace newer state.

## Communication

- Normal reads and writes use the documented JSON API.
- Assistant generation uses POST plus SSE via `fetch` and `ReadableStream` because the request includes a body and authorization headers.
- The merged branch uses transactional realtime events written to the outbox and delivered over authenticated `GET /events/stream` SSE, alongside short-interval polling and revision checks. The support panel preserves per-account/per-case drafts and updates messages, assignments, and status from realtime events. The two-browser realtime acceptance scenario must still be verified end-to-end and recorded in `RESULTS.md`.
- Opening a chat must not stop an assistant stream. Explicit escalation followed by an agent claim must stop/supersede it.

## Handover transaction

The reservation service owns the handover operation. In one database transaction it verifies the current agent and active reservation, marks the reservation and physical item delivered, closes the case, appends history, and inserts one passenger-visible confirmation message. A stable idempotency key makes a retry return the original outcome. Any failure rolls back all changes.

## Domain boundaries

See `MODULE_MAP.md` for module responsibilities. Cases own assignment and case lifecycle; chat owns message persistence and AI stream lifecycle; found-items owns physical item identity and report merging; reservations owns reservation/cancellation/handover transactions; AI provides generation and token estimation but does not mutate business state.

## Consistency

Database constraints protect uniqueness under concurrency. Services translate constraint conflicts to stable API errors. Mutations return a monotonic case revision and assignment version so clients can ignore stale responses. Audit/history rows are written in the same transaction as the state change they describe.

## Design alternative

The selected design is a modular monolith: it keeps one database transaction boundary for reservation, handover, history, and passenger confirmation, while module boundaries keep ownership explicit. A separate service per domain could scale independently, but would make the required atomic handover and reliable event delivery harder to guarantee and would add deployment/communication work that is not justified by this seven-day project. Revisit this choice only with measured need. The project README should cite an executed acceptance test (especially A09/A10) when the implementation exists; do not present an unrun test as evidence.

## AI test mode and observability

The frontend talks to the same backend in mock and real-provider modes. The offline mock emits a chunk each second and completes in about four seconds; it must be cancellable after chunk two. Support-note writes remain available while four independent mock chats stream. Log per chat: first-delta latency, total response time, request count, and estimated input/output tokens. Tests must not need internet or an API key.

For each new assistant reply, `requests` counts provider attempts started by
`RetryPolicy.on_attempt`, including safe retries before the first delta. Failure
or cancellation preserves the count reached so far. A failure before the first
attempt counts as zero. Replaying a stored reply creates no generation log.

The summary token estimator follows the brief: for each word, round its character length divided by four up; count every punctuation mark as one token; add four tokens per message and three per full request. The 180-token cap includes the system prompt. Trimming must preserve an early distinguishing detail and the newest correction.

Optional real AI integration may use an OpenAI-compatible provider such as OpenRouter or Liara with backend-only environment variables for base URL, model ID, and API key. Real-provider smoke checks are separate from offline tests; delivery runs in mock mode without secrets.
