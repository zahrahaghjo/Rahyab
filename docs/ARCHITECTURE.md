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
- Support-panel updates may initially use short-interval polling with server revisions. Confirm the two-second acceptance target under expected load; use a separate event stream if polling cannot meet it.

## Handover transaction

The reservation service owns the handover operation. In one database transaction it verifies the current agent and active reservation, marks the reservation and physical item delivered, closes the case, appends history, and inserts one passenger-visible confirmation message. A stable idempotency key makes a retry return the original outcome. Any failure rolls back all changes.

## Domain boundaries

See `MODULE_MAP.md` for module responsibilities. Cases own assignment and case lifecycle; chat owns message persistence and AI stream lifecycle; found-items owns physical item identity and report merging; reservations owns reservation/cancellation/handover transactions; AI provides generation and token estimation but does not mutate business state.

## Consistency

Database constraints protect uniqueness under concurrency. Services translate constraint conflicts to stable API errors. Mutations return a monotonic case revision and assignment version so clients can ignore stale responses. Audit/history rows are written in the same transaction as the state change they describe.
