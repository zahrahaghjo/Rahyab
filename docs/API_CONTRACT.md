# API Contract v1 — team baseline

Base `/api/v1`; JSON; bearer JWT; UUID string IDs; ISO-8601 UTC datetimes; JSON fields `snake_case`.

## Shared formats
List: `{"items":[],"total":0,"page":1,"page_size":10}`
Error: `{"error":{"code":"RESOURCE_NOT_FOUND","message":"...","details":null}}`
HTTP: 200, 201, 204, 400, 401, 403, 404, 409, 422, 500, 503.

## Roles
`passenger`, `driver`, `support_agent`, `admin`

## Enums
Case: `open`, `waiting_for_user`, `waiting_for_support`, `in_progress`, `resolved`, `closed`.
Found item: `available`, `reserved`, `handed_over`.
Reservation: `active`, `cancelled`, `completed`, `expired`.
Sender: `passenger`, `driver`, `support_agent`, `assistant`.
Message type: `text`, `system`, `internal_note`.

## Endpoints
Auth: `POST /auth/register`, `POST /auth/login`, `GET /auth/me`.
Trips: `GET /trips`, `GET /trips/{trip_id}`.
Cases: `POST /cases`, `GET /cases`, `GET /cases/{case_id}`, `PATCH /cases/{case_id}`, `POST /cases/{case_id}/assign`, `PATCH /cases/{case_id}/status`.
Chat: `GET /cases/{case_id}/messages`, `POST /cases/{case_id}/chat/stream`, `POST /cases/{case_id}/messages`, `POST /cases/{case_id}/internal-notes`.
Found items: `POST /found-items`, `GET /found-items`, `GET /found-items/{item_id}`, `GET /cases/{case_id}/matches`.
Reservations: `POST /reservations`, `GET /reservations/{reservation_id}`, `POST /reservations/{reservation_id}/cancel`, `POST /reservations/{reservation_id}/handover`.

Register body: `{"username":"...","password":"...","full_name":"..."}`.
Case create: `{"trip_id":"uuid","title":"...","description":"...","item_category":"bag"}`.
Found item create: `{"trip_id":"uuid","title":"...","description":"...","category":"bag"}`.
Reservation create: `{"case_id":"uuid","found_item_id":"uuid"}`.

## SSE contract
POST stream accepts `{"content":"..."}` and returns `text/event-stream`.
Events:
`message_start` with `{"message_id":"uuid"}`
`text_delta` with `{"text":"partial text"}`
`message_end` with `{"message_id":"uuid"}`
`error` with `{"code":"AI_PROVIDER_ERROR","message":"..."}`.
Frontend uses `fetch` + `ReadableStream`, not EventSource, because this is POST with JSON. Internal notes must never appear in passenger message history.

## Critical invariants
- Enforce authorization in backend on every endpoint.
- Scope records by role and ownership.
- Reservation must be transactionally protected; concurrent attempts for one item cannot both succeed. Losing request returns 409 `ITEM_ALREADY_RESERVED`.
- Do not change paths, enums or response shapes without agreement and updating this document.
- Login transport must be agreed before implementation: JSON credentials or OAuth2 form; use one consistently.
