# API contract baseline

This document is the shared API contract. Keep implemented routes, schemas, models, and this document aligned; routes listed here are not necessarily all implemented.

## Conventions

- Base path: `/api/v1`
- JSON request/response fields: `snake_case`
- IDs: UUID strings; timestamps: ISO-8601 UTC
- Authentication: HttpOnly `rahyab_access_token` cookie for protected browser endpoints
- Lists: `{"items":[],"total":0,"page":1,"page_size":10}`
- Errors: `{"error":{"code":"RESOURCE_NOT_FOUND","message":"...","details":null}}`
- Expected statuses: 200, 201, 204, 400, 401, 403, 404, 409, 410, 422, 500, 503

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
- Events: `GET /events/stream`
- Summaries: `POST /cases/{case_id}/summary`, `PATCH /cases/{case_id}/summary`, `POST /cases/{case_id}/summary/review`
- Found items/reports: `GET /vehicles`, `POST /found-items`, `GET /found-items`, `GET /found-items/{item_id}`, `PATCH /found-items/{item_id}`, `GET /cases/{case_id}/matches`, `POST /found-reports/merge`
- Reservations: `POST /reservations`, `GET /reservations/{reservation_id}`, `POST /reservations/{reservation_id}/cancel`, `POST /reservations/{reservation_id}/handover`

Routes are proposed until implemented. API owners must specify exact Pydantic schemas, filters, status codes, and role permissions in the PR that adds each group.

### Auth, trips, and cases

- `POST /auth/login` accepts `username` and `password`; it sets an HttpOnly, SameSite=Lax `rahyab_access_token` cookie and returns `expires_in` and a safe `user` object with `id`, `username`, and `role`. The cookie is Secure in production.
- `GET /auth/me` returns the authenticated user's `id`, `username`, and `role`.
- `POST /auth/logout` clears the authentication cookie and returns 204.
- Browser requests that set or clear authentication state, and protected state-changing requests, must send an `Origin` matching the configured CORS origin allowlist. The frontend sends cookies with `credentials: include`.
- Trip endpoints are passenger-only. `GET /trips` returns the standard paginated envelope, ordered by `started_at` descending, with `id`, `vehicle` (`{id, model, plate_number}`), `driver_name`, `started_at`, and `ended_at` per item. `page` defaults to 1 and `page_size` defaults to 10 (maximum 100).
- `GET /trips/{trip_id}` returns the same trip fields. A trip that does not belong to the authenticated passenger returns 404.
- Passenger case creation and ownership behavior are unchanged. `POST /cases` accepts `trip_id`, `item_type`, `description`, and `client_message_id`. It creates the case and its initial public passenger message atomically, returns 201 with the case summary, and requires the trip to belong to the authenticated passenger. `client_message_id` is scoped per passenger for case-creation idempotency: replaying the same key and payload returns the existing case, while reusing it with different data returns 409 `CLIENT_MESSAGE_ID_CONFLICT`.
- Case summaries include `id`, `tracking_code`, `trip_id`, `title` derived from `item_type`, `item_type`, `description`, `status`, `assigned_operator` (`{id, username}` or null), `revision`, `created_at`, and `updated_at`. Passenger `GET /cases` and `GET /cases/{case_id}` retain their current ownership-filtered response. Support responses add `passenger` (`{id, username}`); support details also include the nested trip. A passenger requesting another passenger's case receives 404 `CASE_NOT_FOUND`.

### Support case queues and assignment

- `GET /cases` is available to authenticated passengers, agents, and admins. Passenger results remain scoped to that passenger. Agents and admins may provide `queue=waiting|assigned|mine|closed`, `q` or `tracking_code` (tracking-code or username substring), and `item_type`; search is case-insensitive and `page`/`page_size` keep the standard pagination rules. Without `queue`, support users receive all cases. For agents, `assigned` and `mine` return only that agent's open assigned cases; for admins they return all open assigned cases. `closed` returns closed cases. `waiting` includes unassigned cases with status `ai_handling` or `waiting_agent`. Support responses use `AgentCaseListResponse`/`AgentCaseSummary`, which add `passenger` and `latest_public_message` to the standard case fields.
- Agents and admins may read any case through `GET /cases/{case_id}` so an agent can inspect a waiting case before claiming it. `AgentCaseDetail` adds passenger, trip, `assignment_version`, latest public message, and the latest reservation (active reservation first). Missing IDs return 404 `CASE_NOT_FOUND`.
- `POST /cases/{case_id}/claim` is agent-only and accepts optional `reason` and `idempotency_key` (the legacy required-key payload remains valid). It accepts an unassigned `ai_handling` or `waiting_agent` case, assigns it to the caller, changes status to `in_progress`, increments `assignment_version` and `revision`, records `case_claimed` history, and emits assignment/status events. A row lock ensures exactly one concurrent claim succeeds. A replay with the same key and request does not create another history event, event, or revision increment. A case already assigned returns 409 `CASE_ALREADY_ASSIGNED`; a closed or otherwise non-claimable case returns 409 `CASE_NOT_CLAIMABLE`.
- `POST /cases/{case_id}/assign` is available to admins and to the currently assigned agent. It accepts `agent_id`, optional `idempotency_key`, and `reason` (required when reassigning an already assigned case). The target must have role `agent`. Admins may assign any open case; agents may only reassign a case already assigned to them. It records actor, previous agent, next agent, event time, and reason; updates assignment version and case revision; puts an open case in `in_progress`; and emits assignment/status events. Closed cases cannot be assigned, assigning to the same agent returns 409 `CASE_ALREADY_ASSIGNED`, and reusing an idempotency key with different data returns 409 `IDEMPOTENCY_KEY_CONFLICT`.
- `POST /cases/{case_id}/escalate` is passenger-only. It moves an `ai_handling` case to `waiting_agent`, increments `assignment_version` and `revision`, records `case_escalated` history, and emits a status event.
- Claiming an `ai_handling` case increments the assignment version. The existing chat contract then cancels/supersedes its active AI stream; the case endpoint does not add another AI cancellation mechanism.
- `GET /cases/{case_id}/history` is available to the currently assigned agent and to admins for read-only oversight. Other agents receive 404 `CASE_NOT_FOUND`.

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

- Found-item/report endpoints are available only to authenticated agents/admins. `GET /vehicles` returns registered vehicles as `{id, model, plate_number}` for report entry. `POST /found-items` requires a valid `vehicle_id`, `item_type`, `description`, `location`, `private_marker`, and `found_at`; it creates a physical item and a separate active driver report with the same vehicle and a unique `F-######` tracking code, and returns both IDs. `PATCH /found-items/{item_id}` and `PATCH /found-reports/{report_id}` may change a vehicle, but may not clear it.
- `GET /found-items` is paginated and supports `q` (description or tracking code), `item_type`, `vehicle_id`, and `status` filters. `GET /found-items/{item_id}` returns the item and its reports.
- `PATCH /found-items/{item_id}` updates supplied item fields and synchronizes copied descriptive fields on its active reports so searches and comparisons use current data. Merged reports keep their historical details.
- `GET /found-reports` searches report tracking codes and descriptions and supports item-type, vehicle, and status filters. `PATCH /found-reports/{report_id}` updates that report without changing its tracking code or another report's details. Updating an active report also updates the descriptive fields of its canonical physical item so matching results reflect the edit; merged reports remain historical.
- `POST /found-reports/merge` accepts `source_tracking_code`, `target_tracking_code`, and a nonblank `reason`. It explicitly merges the source into the target, preserves both tracking codes, and returns the canonical item ID and shared item status. It rejects two active reservations and terminal delivered items with 409; replaying the same completed merge returns its canonical result.
- `POST /reservations` resolves a submitted `found_item_id` through any merged-item aliases before availability checks and persistence. A stale client may submit an old item ID; the response and reservation record use the canonical item ID. Replaying the same idempotency key with either the alias or canonical ID returns the same reservation.
- `GET /found-reports/{report_id}/duplicates` returns active candidate reports with deterministic scores and field-level reasons. It never merges automatically; agents must explicitly call the merge endpoint.
- `GET /cases/{case_id}/matches` is restricted to the currently assigned agent. It returns candidate items, a deterministic score, and field-level reasons; unmatched candidates remain in the result with score zero.
- `private_marker` is only returned by support-only found-item endpoints. It must not be included in passenger responses or AI/model inputs.

Do not include `private_marker` in passenger-facing response schemas or AI inputs.

## Passenger and support chat integration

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
- POST `/cases/{case_id}/messages` is agent-only and returns 201. It accepts
  `{"content":"We are checking the report","client_message_id":"<UUID>"}`.
  Only the case's currently assigned agent may send a public reply. The reply
  is stored as a public `agent` message with `stream_status=completed` and
  emits a `message.created` event; a repeated client ID with the same sender,
  visibility, and content returns the original message. Reusing the ID with
  different data returns 409 `CLIENT_MESSAGE_ID_CONFLICT`. Unassigned,
  differently assigned, or missing cases return 404 `CASE_NOT_FOUND`; a closed
  case returns 409 `CASE_CLOSED`.
- `GET /cases/{case_id}/support/messages` is the agent-facing alias for public
  case history and excludes internal notes and internal messages.
- GET `/cases/{case_id}/internal-notes` is available to agents and admins and
  returns only internal agent notes in an independent newest-first paginated
  envelope with `id`, `role`, `author_id`, `author_username`, `content`,
  `created_at`, and nullable `client_message_id`. Missing cases return 404
  `CASE_NOT_FOUND`. Passenger access returns 403 `FORBIDDEN`.
- POST `/cases/{case_id}/internal-notes` is agent-only and returns 201. It
  accepts the same `content` and `client_message_id` fields as an agent public
  reply. Only the currently assigned agent may add a note. Notes use
  `role=agent` and `visibility=internal`, emit an internal `message.created`
  event, and are never returned by public message history or sent to AI.
  Admins have read-only access to this endpoint group.
- For a passenger's own `waiting_agent` or `in_progress` case, POST
  `/cases/{case_id}/chat/messages` with `content` and a UUID `client_message_id`.
  Returns the public passenger message (200), including on identical replay.
  Only new messages increment revision and emit `message.created`. No AI call.
  Other states return 409 `SUPPORT_CHAT_UNAVAILABLE`, conflicting keys return
  409 `CLIENT_MESSAGE_ID_CONFLICT`, and non-owned cases return 404.
- After creation, POST `/cases/{case_id}/chat/stream` with
  `{"initial_message_id":"<persisted passenger message UUID>"}`. Find this row by
  matching the creation key to the public history's `client_message_id`. The
  passenger must own the case. This creates no passenger row. A missing or
  mismatched initial row returns 404, and a conversation already continued
  without an initial attempt returns 409 (`QUESTION_UNAVAILABLE`). Replays
  reuse the existing attempt even when it failed or is still running.
- For a new turn, POST `/cases/{case_id}/chat/stream` with
  `{"content":"My bag is missing","client_message_id":"50fd7767-2e5e-46ff-853d-e109314f902b"}`.
  After case creation, start the first reply with the saved description and
  its original client_message_id. Only the sole initial public report may start
  its first attempt this way. Opening history alone never starts generation.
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
  reservation fields and the resulting `case_revision`. When the reserved item
  has an active driver report, its ID is stored in `found_report_id`. A new
  reservation also appends one public `system` message to the passenger chat
  stating that the item was reserved; the agent's reservation reason stays
  support-only.
- `GET /reservations/{reservation_id}` returns the reservation only to the
  currently assigned agent of its case.
- `POST /reservations/{reservation_id}/cancel` accepts a nonblank `reason` and
  UUID `idempotency_key`. It changes an active reservation to `cancelled` and
  the physical item to `free`. A replay addresses that reservation only; it
  never cancels a later reservation for the same item. The response includes
  the resulting `case_revision`. A new cancellation also appends one public
  `system` message stating that the reservation was cancelled; the
  cancellation reason stays support-only.
- `POST /reservations/{reservation_id}/handover` accepts a UUID
  `idempotency_key`. It requires an active reservation and atomically marks the
  reservation and item `delivered`, closes the case, records history, and adds
  one public confirmation message to the passenger chat. A replay does not add
  another message or history entry.
- `PATCH /cases/{case_id}/status` accepts `{"status":"closed","reason":"...","idempotency_key":"<uuid>"}`
  to close without handover. The required reason is also used to cancel any
  active reservation and release its item in the same transaction. When an
  active reservation is released, the passenger receives the same generic
  cancellation `system` message without the reason.
- `GET /cases/{case_id}/history` returns paginated lifecycle events for the
  currently assigned agent or an admin, including event type, reservation ID,
  actor name, previous/next agent names when present, reason, and timestamp.

Reservation statuses are `active`, `cancelled`, and `delivered`; physical item
statuses are `free`, `reserved`, and `delivered`. Delivered items are terminal.
Database partial unique indexes allow at most one active reservation per item
and per case. Expected conflicts return 409, including `ITEM_ALREADY_RESERVED`,
`CASE_ALREADY_RESERVED`, `CASE_NOT_ACTIVE`, `RESERVATION_NOT_ACTIVE`,
`RESERVATION_STATE_CONFLICT`, `RESERVATION_CONFLICT`, and
`IDEMPOTENCY_KEY_CONFLICT`.

## SSE contract

`POST /cases/{case_id}/chat/stream` accepts either `initial_message_id` alone or both `content` and `client_message_id`, and returns `text/event-stream`. Use `fetch` plus `ReadableStream` on the frontend because the request is POST with JSON and cookie credentials.

Events:

- `message_start`: `{"message_id":"uuid"}`
- `text_delta`: `{"text":"partial text"}`
- `message_end`: `{"message_id":"uuid"}`
- `error`: `{"code":"AI_PROVIDER_ERROR","message":"..."}`

Only send `message_end` after the complete response is persisted. A disconnected/claimed stream must not be represented as a completed assistant reply. Internal notes never appear in passenger history. On backend startup, assistant replies left in `streaming` state by an interrupted process are marked `failed` so the passenger can retry them instead of being blocked by `STREAM_ACTIVE`/`NOT_RETRYABLE`.

## Realtime event contract

This is the shared contract for passenger/agent live updates. The transactional
outbox, publisher, and authenticated SSE delivery route `GET /events/stream` are
implemented; frontend integration consumes this contract.

### Transport

- Server-to-client stream: `GET /api/v1/events/stream?after=<sequence>` as
  `text/event-stream`. Authentication uses the existing `rahyab_access_token`
  cookie only; identity is never accepted from query parameters or event input.
  Missing, invalid, or expired cookies return 401 before the stream starts; a
  stream closes when its token expires.
- The client sends its last processed `sequence` as `after` (or `Last-Event-ID`).
  Omitting both starts at the latest published sequence (only new events).
  Explicitly passing `after=0` replays retained events from the beginning.
  Events are at-least-once; clients deduplicate by `event_id` and apply in
  `sequence` order.
- Frames use `id: <sequence>`, `event: <event_type>`, and a JSON `data:` line
  containing the common envelope plus event-specific fields. Comment frames
  `: keep-alive` may arrive during idle periods.
- A cursor ahead of the published sequence, or behind the retained window,
  returns pre-stream HTTP 410 with code `EVENT_CURSOR_UNAVAILABLE`; the client
  must resynchronize through the normal REST endpoints. Published events are
  currently retained without pruning.
- Invalid `after` values return 422. The stream polls the outbox every
  `event_stream_poll_interval_seconds` (default `0.25`).

### Common envelope

Every event has these fields:

- `event_id`: stable UUID, unchanged on replay
- `event_type`: one of the event types below
- `case_id`: UUID of the case the event belongs to
- `occurred_at`: ISO-8601 UTC timestamp
- `sequence`: positive integer assigned by the outbox relay; strictly increasing
- plus the event-specific fields below

### Event types

- `case.created`
  - `case`: the created case summary shape (`id`, `tracking_code`, `trip_id`,
    `title`, `item_type`, `description`, `status`, `assigned_operator`,
    `revision`, `created_at`, `updated_at`), plus `passenger`
    (`{"id": UUID, "username": str}`).
  - Recorded in the same transaction as case and initial message creation;
    idempotent retries and rolled-back creations emit no event.
- `message.created`
  - `message`: the persisted message. Public messages use the existing
    passenger message shape (`id`, `role`, `content`, `stream_status`,
    `created_at`, `client_message_id`, `can_retry`). Internal message events
    also include `visibility: "internal"`.
  - Current implementation records events for accepted passenger messages and
    completed assistant replies. Internal events must use
    `visibility="internal"` and must never be delivered to passengers.
- `case.assignment_changed`
  - `assigned_agent`: `{"id": UUID, "username": str}` or `null`
  - `previous_assigned_agent_id`: UUID or `null`
  - `revision`: integer case revision after the change
- `case.status_changed`
  - `status`: current case status value
  - `revision`: integer case revision after the change

### Persistence, ordering, and delivery

- Events are written with `record_event(session, case_id=..., event_type=...,
  payload=..., visibility="public"|"internal")` inside the same database
  transaction as the domain change. Do not call it after commit or outside a
  transaction; a rollback must also remove the event.
- The outbox relay (`app.modules.events.service.relay_forever`, started by the
  app lifespan) assigns monotonic `sequence` values to committed unpublished
  rows and marks them published. Failed relay attempts leave rows unpublished
  and are retried. Publishing a row never duplicates the domain change.
- The relay runs at `event_relay_interval_seconds` (default `0.25`); a single
  advisory lock serializes relay workers on PostgreSQL. Delivery is
  at-least-once with stable `event_id`; ordering is guaranteed by `sequence`.
- Idempotent API replays that return an existing record must not record a new
  event. Record an event only when new state or a new message is persisted.

### Role visibility

- Passengers receive only events for cases they own and only `visibility="public"`
  events. Internal notes and internal messages must never reach them.
- Agents receive events for their own assigned cases and unassigned support
  queue cases (`ai_handling`/`waiting_agent`), and may receive
  `visibility="internal"` events for them. Events for cases assigned to another
  agent are filtered out, except `case.assignment_changed` events where the
  agent is the previous assignee or where the case was unassigned before the
  change, so previous agents and agents watching the unassigned queue receive
  the assignment update. The shared case rule lives in
  `app.modules.cases.access` and is used by the event query filter.
- Admins receive all case events, including `visibility="internal"`.
- `case.assignment_changed` and `case.status_changed` are public events.

### Support task integration requirements

The Support Dashboard & Case Handling task:

1. Record `case.assignment_changed` in the same transaction as claim,
   reassign, or unassign, after updating `assigned_agent_id`,
   `assignment_version`, status, history, and `revision`. Include the new
   `assigned_agent` (`{id, username}` or `null`), the previous agent ID, and
   the new `revision`.
2. Record `case.status_changed` in the same transaction as each status
   transition, including the new status and `revision`.
3. Record `message.created` for agent replies (`visibility="public"`) and
   internal notes (`visibility="internal"`) after flushing the message so its
   ID and `created_at` are populated. Public message payloads use the existing
   message shape; internal message payloads add `visibility: "internal"`.
4. Increment `case.revision` in the same transaction for every assignment or
   status change and return it in case responses.
5. Write no event when a request is rejected, rolled back, or is an idempotent
   replay returning existing state.
6. Avoid creating a second event table or event bus; import `record_event`
   from `app.modules.events.service` and run migration
   `c4d9e7f2a1b6_add_realtime_events_outbox.py`.
7. Define and share the agent-case access rule used for event filtering
   (which agents may see which cases and internal events).
8. Keep agent chat drafts in local component state (not derived from server
   message lists) so realtime updates and reconnects cannot clear them, and
   share the agent reply/internal-note response shapes with the realtime task.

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
examples](../backend/app/modules/summaries/README.md). Summary routes do not emit
realtime events; realtime clients refresh summaries through the REST endpoints.

## Support agent panel

The support endpoints use the same cookie authentication and Origin checks as
other protected routes. Agents work the panel while admins retain read-only
oversight plus assignment permission as described above.

- `GET /cases` returns `AgentCaseListResponse` for support users with
  `passenger`, `latest_public_message`, and the standard case fields. Query
  filters: `queue=waiting|assigned|mine|closed`, `q`/`tracking_code`, and
  `item_type`; pagination uses `page` and `page_size`.
- `GET /cases/{case_id}` returns `AgentCaseDetail` for support users with the
  passenger, trip, `assignment_version`, latest public message, and latest
  reservation (active reservation first).
- `GET /cases/{case_id}/support/messages` returns public message history
  newest-first for agents; internal notes are excluded.
- `GET /found-reports/{report_id}/matches` returns deterministic candidate
  case scores and field-level reasons for a found report. It includes
  unmatched open cases with score zero and never includes `private_marker`.
- Existing reservation, cancellation, handover, close, history, summary, and
  found-item endpoints keep their documented contracts with realtime events
  emitted where documented in the realtime section.

