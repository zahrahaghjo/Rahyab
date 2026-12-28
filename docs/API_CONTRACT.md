# API contract baseline

This document describes the team target. The passenger chat branch implements health checks and the three passenger routes described below. Other groups remain targets until verified.

## Conventions

- Base path: `/api/v1`
- JSON request/response fields: `snake_case`
- IDs: UUID strings; timestamps: ISO-8601 UTC
- Authentication: `Authorization: Bearer <JWT>` for protected endpoints
- Lists: `{"items":[],"total":0,"page":1,"page_size":10}`
- Errors: `{"error":{"code":"RESOURCE_NOT_FOUND","message":"...","details":null}}`
- Expected statuses: 200, 201, 204, 400, 401, 403, 404, 409, 422, 500, 503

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

## Important request fields

- Case creation: `trip_id`, `item_type`, `description`, `client_message_id`
- Case reads/list: include stable case tracking code, status, current responder mode, revision, and latest passenger-message persistence state where relevant; list filters include queue, tracking code, and item type.
- Message creation: `content`, `client_message_id`
- Found item: `vehicle_id`, `item_type`, `description`, `location`, `private_marker`, `found_at`
- Reservation: `case_id`, `found_item_id`, `reason`, `idempotency_key`
- Cancellation: `reason`, `idempotency_key`
- Handover: `idempotency_key`
- Case claim/reassignment/close: operation-specific idempotency key; reassignment/closure reason where applicable

Logout must invalidate the current session/token according to the agreed JWT strategy. If access tokens are stateless, document the revocation/expiry behavior instead of exposing a logout endpoint that only appears to revoke a token.

Do not include `private_marker` in passenger-facing response schemas or AI inputs.

## Passenger chat integration

The following details are branch proposals for team review. All paths use the
base prefix above. Apply Alembic revision `348cbd27df02` before using chat.
Until shared authentication is available, set a private backend `JWT_SECRET`.
Use an HS256 bearer token with an existing passenger UUID in `sub` and a future
`exp`. The built-in development secret is rejected. No token minting route is added.

Open `/cases/<case-uuid>` on the frontend and enter the token without the Bearer
prefix. It stays in component memory. Sample IDs such as `case-1` still use mock
pages. Use an existing unassigned `ai_handling` case owned by the passenger.
The shared AI module selects the provider and supplies offline mock mode.
If the module is missing, the question stays saved and the attempt fails
with an SSE `AI_PROVIDER_ERROR`. Retry after the AI module is available.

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

Before streaming, errors use the JSON envelope. Expect 401 for invalid credentials,
403 for another role, 404 for inaccessible cases or missing attempts, 422 for
invalid input and 503 for missing auth configuration. Conflicts return 409
(`CLIENT_MESSAGE_ID_CONFLICT`, `CASE_CLOSED`, `AI_UNAVAILABLE`, `STREAM_ACTIVE`,
`NOT_RETRYABLE`, `MESSAGE_ALREADY_SAVED` or `QUESTION_UNAVAILABLE`).
After the stream starts, an error event or EOF without message_end is incomplete.
Replayed nonfinal responses use STREAM_STREAMING, STREAM_FAILED or STREAM_CANCELLED.

## SSE contract

`POST /cases/{case_id}/chat/stream` accepts `content` and `client_message_id`, and returns `text/event-stream`. Use `fetch` plus `ReadableStream` on the frontend because the request is POST with JSON and bearer authorization.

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
