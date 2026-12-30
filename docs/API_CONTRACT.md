# API contract baseline

This document is the shared API contract. Keep implemented routes, schemas, models, and this document aligned; routes listed here are not necessarily all implemented.

## Conventions

- Base path: `/api/v1`
- JSON request/response fields: `snake_case`
- IDs: UUID strings; timestamps: ISO-8601 UTC
- Authentication: HttpOnly `rahyab_access_token` cookie for protected browser endpoints
- Lists: `{"items":[],"total":0,"page":1,"page_size":10}`
- Errors: `{"error":{"code":"RESOURCE_NOT_FOUND","message":"...","details":null}}`
- Expected statuses: 200, 201, 204, 400, 401, 403, 404, 409, 422, 500, 503

## Pagination and HTTP errors

Paginated reads accept integer query parameters `page` (default 1, minimum 1)
and `page_size` (default 10, range 1–100). Apply authorization and filters
before counting. Order by a stable key with a unique tie-breaker before
pagination. `total` counts all matching rows. A page beyond the last returns
200 with empty `items` and the original total.

Invalid pagination parameters return HTTP 422. For example, `?page=0` yields:

```json
{"error":{"code":"VALIDATION_ERROR","message":"Request validation failed","details":[{"loc":["query","page"],"msg":"Input should be greater than or equal to 1","type":"greater_than_equal"}]}}
```

Use `error.code` for client logic. Validation details contain one entry per
issue. Other errors may have null details. Unexpected HTTP 500 responses use
`INTERNAL_SERVER_ERROR` without diagnostic data. OpenAPI declares the shared
`ErrorResponse` for 422 and 500. Document additional errors per endpoint.
Errors after SSE streaming begins follow the SSE contract below.

## Roles and model vocabulary

Current `User` role constraint: `passenger`, `agent`, `admin`. The starter schema does not have a `driver` role or public registration workflow. Use `agent` consistently unless the team approves a migration and contract change.

Current model values:

- Case: `ai_handling`, `waiting_agent`, `in_progress`, `closed`
- Found item: `free`, `reserved`, `delivered`
- Found report: `active`, `merged`
- Reservation: `active`, `cancelled`, `delivered`
- Message role: `passenger`, `agent`, `assistant`, `system`
- Message visibility: `public`, `internal`
- Assistant stream: `streaming`, `completed`, `cancelled`, `failed`

These values differ from earlier contract drafts. Do not support both sets implicitly; coordinate a migration if alternate names are selected.

## Endpoint groups (target)

- Auth: `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`
- Trips: `GET /trips`, `GET /trips/{trip_id}`
- Cases: `POST /cases`, `GET /cases`, `GET /cases/{case_id}`, `POST /cases/{case_id}/claim`, `POST /cases/{case_id}/assign`, `PATCH /cases/{case_id}/status`, `GET /cases/{case_id}/history`
- Messages: `GET /cases/{case_id}/messages`, `POST /cases/{case_id}/messages`, `POST /cases/{case_id}/chat/stream`, `POST /cases/{case_id}/internal-notes`, `POST /cases/{case_id}/chat/retry`
- Summaries: `POST /cases/{case_id}/summary`, `PATCH /cases/{case_id}/summary`, `POST /cases/{case_id}/summary/review`
- Found items/reports: `POST /found-items`, `GET /found-items`, `GET /found-items/{item_id}`, `PATCH /found-items/{item_id}`, `GET /cases/{case_id}/matches`, `POST /found-reports/merge`
- Reservations: `POST /reservations`, `GET /reservations/{reservation_id}`, `POST /reservations/{reservation_id}/cancel`, `POST /reservations/{reservation_id}/handover`

Routes are proposed until implemented. API owners must specify exact Pydantic schemas, filters, status codes, and role permissions in the PR that adds each group.

### Auth, trips, and cases

- `POST /auth/login` accepts `username` and `password`; it sets an HttpOnly, SameSite=Lax `rahyab_access_token` cookie and returns `expires_in` and a safe `user` object with `id`, `username`, and `role`. The cookie is Secure in production.
- `GET /auth/me` returns the authenticated user's `id`, `username`, and `role`.
- `POST /auth/logout` clears the authentication cookie and returns 204.
- Browser requests that set or clear authentication state, and protected state-changing requests, must send an `Origin` matching the configured CORS origin allowlist. The frontend sends cookies with `credentials: include`.
- Trip endpoints are passenger-only. `GET /trips` returns the standard paginated envelope, ordered by `started_at` descending, with `id`, `vehicle` (`{id, model, plate_number}`), `driver_name`, `started_at`, and `ended_at` per item. `page` defaults to 1 and `page_size` defaults to 10 (maximum 100).
- `GET /trips/{trip_id}` returns the same trip fields. A trip that does not belong to the authenticated passenger returns 404.
- Case endpoints are passenger-only. `POST /cases` accepts `trip_id`, `item_type`, `description`, and `client_message_id`. It creates the case and its initial public passenger message atomically, returns 201 with the case summary, and requires the trip to belong to the authenticated passenger. `client_message_id` is scoped per passenger for case-creation idempotency: replaying the same key and payload returns the existing case, while reusing it with different data returns 409 `CLIENT_MESSAGE_ID_CONFLICT`.
- Case summaries include `id`, `tracking_code`, `trip_id`, `title` derived from `item_type`, `item_type`, `description`, `status`, `assigned_operator` (`{id, username}` or null), `revision`, `created_at`, and `updated_at`. `GET /cases` returns the paginated envelope newest first; `GET /cases/{case_id}` returns the same fields plus a nested `trip` using the Trip response shape. Other passengers' cases return 404 `CASE_NOT_FOUND`.

## Important request fields

- Case creation: `trip_id`, `item_type`, `description`, `client_message_id`
- Case reads/list: include stable case tracking code, status, current responder mode, revision, and latest passenger-message persistence state where relevant; list filters include queue, tracking code, and item type.
- Message creation: `content`, `client_message_id`
- Found item: `vehicle_id`, `item_type`, `description`, `location`, `private_marker`, `found_at`
- Reservation: `case_id`, `found_item_id`, `reason`, `idempotency_key`
- Cancellation: `reason`, `idempotency_key`
- Handover: `idempotency_key`
- Case claim/reassignment/close: operation-specific idempotency key; reassignment/closure reason where applicable

### Found items and driver reports

- These endpoints are available only to authenticated agents/admins. `POST /found-items` accepts `vehicle_id` (nullable), `item_type`, `description`, `location`, `private_marker`, and `found_at`. It creates a physical item and a separate active driver report with a unique `F-######` tracking code and returns both IDs.
- `GET /found-items` is paginated and supports `q` (description or tracking code), `item_type`, `vehicle_id`, and `status` filters. `GET /found-items/{item_id}` returns the item and its reports.
- `PATCH /found-items/{item_id}` updates supplied item fields and synchronizes copied descriptive fields on its reports so searches and comparisons use current data.
- `GET /found-reports` searches report tracking codes and descriptions and supports item-type, vehicle, and status filters. `PATCH /found-reports/{report_id}` updates that report without changing its tracking code or another report's details.
- `POST /found-reports/merge` accepts `source_tracking_code`, `target_tracking_code`, and a nonblank `reason`. It explicitly merges the source into the target, preserves both tracking codes, and returns the canonical item ID and shared item status. It rejects two active reservations and terminal delivered items with 409; replaying the same completed merge returns its canonical result.
- `POST /reservations` resolves a submitted `found_item_id` through any merged-item aliases before availability checks and persistence. A stale client may submit an old item ID; the response and reservation record use the canonical item ID. Replaying the same idempotency key with either the alias or canonical ID returns the same reservation.
- `GET /found-reports/{report_id}/duplicates` returns active candidate reports with deterministic scores and field-level reasons. It never merges automatically; agents must explicitly call the merge endpoint.
- `GET /cases/{case_id}/matches` is restricted to the currently assigned agent. It returns candidate items, a deterministic score, and field-level reasons; unmatched candidates remain in the result with score zero.
- `private_marker` is only returned by support-only found-item endpoints. It must not be included in passenger responses or AI/model inputs.

Do not include `private_marker` in passenger-facing response schemas or AI inputs.

## Passenger chat integration

Apply Alembic revision `348cbd27df02`. All three routes use the Auth and trips
cookie flow above. Log in using `POST /auth/login` with a passenger account.
Use `credentials: "include"` on login, history, stream and retry. Both POST
routes require an allowed Origin. The server reads the passenger ID from the
authenticated user. A case outside that passenger's scope returns 404.

AI integration targets the shared `app.ai` service with
`stream_follow_up(context, provider, expected_case_id=case_id)` using the
authorized case. Without that module, history remains available and an accepted
question is preserved with a failed attempt and an SSE `AI_PROVIDER_ERROR`.
Retry once the service is available.

- GET `/cases/{case_id}/messages` returns the public, newest-first paginated
  history (page starts at 1, page_size 1–100, default 10). Each item contains
  `id`, `role`, `created_at`, `content`, nullable `client_message_id`,
  `stream_status` and `can_retry`. Internal notes are excluded.
- POST `/cases/{case_id}/chat/stream` with
  `{"content":"My bag is missing","client_message_id":"50fd7767-2e5e-46ff-853d-e109314f902b"}`.
  Reuse the UUID for a transport retry. A fresh UUID creates another question.
  A duplicate replays the original response or reports its incomplete status
  without invoking generation. Stop with AbortController, then refresh history.
- POST `/cases/{case_id}/chat/retry` with `{"message_id":"<assistant UUID>"}`
  for an interrupted reply with `can_retry=true`. No question is inserted.
  Concurrent retries of the same reply resolve to one attempt. To retry a later
  failure, use that later response ID.

Before streaming, errors use the JSON envelope. Expect 401 for a missing, invalid
or expired cookie, 403 for a non-passenger or disallowed/missing POST Origin
(`CSRF_VALIDATION_FAILED`), 404 for inaccessible cases or missing attempts,
and 422 for invalid input. Origin validation precedes cookie validation.
Conflicts return 409
(`CLIENT_MESSAGE_ID_CONFLICT`, `CASE_CLOSED`, `AI_UNAVAILABLE`, `STREAM_ACTIVE`,
`NOT_RETRYABLE`, `MESSAGE_ALREADY_SAVED` or `QUESTION_UNAVAILABLE`).
After the stream starts, an error event or EOF without message_end is incomplete.
If an agent claims the case, the stream emits an error with code `STREAM_CANCELLED`
even before the first text delta. The assistant reply stays cancelled. An empty
provider response while AI still owns the case yields `AI_PROVIDER_ERROR`.
Replayed nonfinal responses use STREAM_STREAMING, STREAM_FAILED or STREAM_CANCELLED.

## Reservation, cancellation, and handover

These endpoints require an authenticated `agent` who is currently assigned to
the case. State-changing requests require an allowed `Origin`. All writes lock
the case and physical item as needed and commit their state and history together.

- `POST /reservations` accepts `case_id`, `found_item_id`, a nonblank `reason`,
  and a UUID `idempotency_key`. It creates one active reservation and changes
  the physical item's status from `free` to `reserved`. Replaying the same key
  and payload returns the existing reservation. A key reused with different
  data returns 409 `IDEMPOTENCY_KEY_CONFLICT`. The response includes the
  reservation fields and the resulting `case_revision`.
- `GET /reservations/{reservation_id}` returns the reservation only to the
  currently assigned agent of its case.
- `POST /reservations/{reservation_id}/cancel` accepts a nonblank `reason` and
  UUID `idempotency_key`. It changes an active reservation to `cancelled` and
  the physical item to `free`. A replay addresses that reservation only; it
  never cancels a later reservation for the same item. The response includes
  the resulting `case_revision`.
- `POST /reservations/{reservation_id}/handover` accepts a UUID
  `idempotency_key`. It requires an active reservation and atomically marks the
  reservation and item `delivered`, closes the case, records history, and adds
  one public confirmation message to the passenger chat. A replay does not add
  another message or history entry.
- `PATCH /cases/{case_id}/status` accepts `{"status":"closed","reason":"...","idempotency_key":"<uuid>"}`
  to close without handover. The required reason is also used to cancel any
  active reservation and release its item in the same transaction.
- `GET /cases/{case_id}/history` returns paginated lifecycle events for the
  currently assigned agent, including event type, reservation ID, actor name,
  previous/next agent names when present, reason, and timestamp.

Reservation statuses are `active`, `cancelled`, and `delivered`; physical item
statuses are `free`, `reserved`, and `delivered`. Delivered items are terminal.
Database partial unique indexes allow at most one active reservation per item
and per case. Expected conflicts return 409, including `ITEM_ALREADY_RESERVED`,
`CASE_ALREADY_RESERVED`, `CASE_NOT_ACTIVE`, `RESERVATION_NOT_ACTIVE`,
`RESERVATION_STATE_CONFLICT`, `RESERVATION_CONFLICT`, and
`IDEMPOTENCY_KEY_CONFLICT`.

## SSE contract

`POST /cases/{case_id}/chat/stream` accepts `content` and `client_message_id`, and returns `text/event-stream`. Use `fetch` plus `ReadableStream` on the frontend because the request is POST with JSON and cookie credentials.

Events:

- `message_start`: `{"message_id":"uuid"}`
- `text_delta`: `{"text":"partial text"}`
- `message_end`: `{"message_id":"uuid"}`
- `error`: `{"code":"AI_PROVIDER_ERROR","message":"..."}`

Only send `message_end` after the complete response is persisted. A disconnected/claimed stream must not be represented as a completed assistant reply. Internal notes never appear in passenger history.

## Required invariants

- Enforce role, ownership, and current-assignee authorization on every relevant request.
- A case has at most one current assigned agent; concurrent claim attempts have one winner.
- A physical item and a case each have at most one active reservation.
- Reservation, cancellation, handover, and message retry behavior is idempotent and transactionally protected.
- Expected uniqueness conflicts return 409 with stable codes, such as `CASE_ALREADY_ASSIGNED` and `ITEM_ALREADY_RESERVED`.
- Handover state, history, and the passenger-visible confirmation commit atomically.
- Never expose internal notes or private driver markers to passengers.
- Changing endpoint paths, enums, or response shapes requires agreement and updating this document.

## Support summaries

The assigned agent on an in_progress case can POST `/cases/{case_id}/summary`
with an empty object (201), PATCH the same path with expected_version and
one or more changed text fields (200), or POST `/cases/{case_id}/summary/review`
with expected_version and decision approved or rejected (200). Changes require
a fresh draft. Existing summaries block ordinary creation with 409.

The current `develop` implementation also supports read-only GET on the same
summary path (200), and POST with
`{"regenerate":true,"expected_version":3}` for a stale or rejected summary
(201). Regeneration appends a new draft and retains the old row. Use the
returned ID and version. These routes are implemented in
`backend/app/modules/summaries/router.py`; see the [request, response and error
examples](../backend/app/modules/summaries/README.md). Realtime events are not
part of `develop`'s implemented API; see `docs/ARCHITECTURE.md` for that status.

## Support agent panel

The support endpoints use the same cookie authentication and Origin checks as
other protected routes. The panel is available to the `agent` role only.

- `GET /cases` is role-aware. For an agent it returns `AgentCaseListResponse`
  with `passenger`, `latest_public_message`, and the standard case fields.
  Query filters: `queue=waiting|mine|closed`, `q` (tracking code or username),
  and `item_type`; pagination uses `page` and `page_size`.
- `GET /cases/{case_id}` returns `AgentCaseDetail` for agents. It adds the
  passenger, trip, `assignment_version`, latest public message, and the latest
  reservation (active reservation first) to the case summary.
- `POST /cases/{case_id}/claim` accepts optional `reason` and
  `idempotency_key`. Only an unassigned `ai_handling` or `waiting_agent` case can
  be claimed. The operation locks the case, sets `in_progress`, increments
  `assignment_version` and `revision`, records `case_claimed` history, and
  cancels an active assistant stream. A competing claim returns 409
  `CASE_ALREADY_ASSIGNED`.
- `POST /cases/{case_id}/assign` accepts `agent_id`, required `reason`, and
  optional `idempotency_key`. Only the current agent can reassign. The target
  must be an `agent`. History records `case_reassigned` with actor, previous
  agent, next agent, reason, and time. Stale agents receive 404.
- `POST /cases/{case_id}/escalate` is passenger-only. It moves an
  `ai_handling` case to `waiting_agent`, increments `assignment_version` and
  `revision`, records `case_escalated`, and stops AI ownership.
- `GET /cases/{case_id}/support/messages` returns the public message history
  newest-first for agents. Internal notes are excluded.
- `POST /cases/{case_id}/messages` accepts `content` and `client_message_id`.
  Only the current assigned agent can send. It creates one public `agent`
  message, increments the case revision, and is idempotent per case and
  `client_message_id`. Closed cases return 409 `CASE_CLOSED`.
- `GET /cases/{case_id}/internal-notes` returns support-only notes newest-first
  with `author_username`. `POST /cases/{case_id}/internal-notes` accepts
  `content` and `client_message_id` and has the same current-agent,
  idempotency, and closed-case rules as public replies. Internal notes are
  never returned by passenger message history or included in AI inputs.
- `GET /found-reports/{report_id}/matches` returns deterministic candidate
  case scores and field-level reasons for a found report. It includes
  unmatched open cases with score zero and never includes `private_marker`.
- Existing reservation, cancellation, handover, close, history, summary, and
  found-item endpoints keep their documented contracts.

