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

### Auth and trips

- `POST /auth/login` accepts `username` and `password`; it sets an HttpOnly, SameSite=Lax `rahyab_access_token` cookie and returns `expires_in` and a safe `user` object with `id`, `username`, and `role`. The cookie is Secure in production.
- `GET /auth/me` returns the authenticated user's `id`, `username`, and `role`.
- `POST /auth/logout` clears the authentication cookie and returns 204.
- Browser requests that set or clear authentication state, and protected state-changing requests, must send an `Origin` matching the configured CORS origin allowlist. The frontend sends cookies with `credentials: include`.
- Trip endpoints are passenger-only. `GET /trips` returns the standard paginated envelope, ordered by `started_at` descending, with `id`, `vehicle_id`, `vehicle_model`, `vehicle_plate_number`, `started_at`, and `ended_at` per item. `page` defaults to 1 and `page_size` defaults to 10 (maximum 100).
- `GET /trips/{trip_id}` returns the same trip fields. A trip that does not belong to the authenticated passenger returns 404.

## Important request fields

- Case creation: `trip_id`, `item_type`, `description`, `client_message_id`
- Case reads/list: include stable case tracking code, status, current responder mode, revision, and latest passenger-message persistence state where relevant; list filters include queue, tracking code, and item type.
- Message creation: `content`, `client_message_id`
- Found item: `vehicle_id`, `item_type`, `description`, `location`, `private_marker`, `found_at`
- Reservation: `case_id`, `found_item_id`, `reason`, `idempotency_key`
- Cancellation: `reason`, `idempotency_key`
- Handover: `idempotency_key`
- Case claim/reassignment/close: operation-specific idempotency key; reassignment/closure reason where applicable

Do not include `private_marker` in passenger-facing response schemas or AI inputs.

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
