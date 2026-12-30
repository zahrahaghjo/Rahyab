# Module map

This maps the current `develop` layout and ownership boundaries. Backend modules listed below contain code, but module presence alone does not prove that all brief behavior is complete or that the frontend is integrated; in particular, the support dashboard currently uses fixtures for case workflows.

| Domain | Backend location | Frontend location | Owns |
|---|---|---|---|
| Shared infrastructure | `backend/app/core/`, `database/`, `api/` | `frontend/src/app/`, `api/`, `components/` | settings, sessions, errors, API client, shared UI |
| Authentication | `backend/app/modules/auth/` | `frontend/src/features/auth/` | login, token/session identity, roles |
| Trips | `backend/app/modules/trips/` | `frontend/src/features/trips/` | passenger-owned trip reads |
| Cases | `backend/app/modules/cases/` | `frontend/src/features/cases/` | case lifecycle, assignment, queues, history |
| Chat | `backend/app/modules/chat/` | `frontend/src/features/chat/` | public messages, internal notes, stream attempts |
| Found items and reports | `backend/app/modules/found_items/` | `frontend/src/features/lost-items/` | physical item, driver report, matching, merge |
| Reservations | `backend/app/modules/reservations/` | `frontend/src/features/reservations/` | reserve, cancel, handover |
| AI | `backend/app/ai/` | consumed by chat/case features | provider interface, mock, prompts, token estimator |
| Summaries | `backend/app/modules/summaries/` | case/support UI | summary generation, review, staleness |

## Service ownership

- Cases service: case visibility, claim, reassignment, close, revision updates.
- Chat service: message authorization, idempotent message creation, stream lifecycle and public/internal separation.
- Found-items service: report tracking codes, physical-item identity, matching and explicit merge.
- Reservations service: all reservation state transitions and their transaction boundaries.
- AI adapter: provider calls, deterministic test mock and usage metrics; it must not bypass domain services.

Cross-module workflows call the service that owns the state transition. For example, case closure without handover calls the reservations service to release an active reservation within the coordinated transaction.

## Current integration notes on `develop`

- Auth, passenger trips/cases/chat, found-item and report operations, reservations, and summary routes are registered in `backend/app/api/v1/router.py`.
- Support-agent case queues/assignment UI is not integrated with those backend workflows on this branch; the dashboard uses frontend fixtures.
- No realtime outbox or `GET /events/stream` route is registered on this branch. The two-browser realtime requirement remains open; do not infer completion from the separate `feature/realtime-sync` branch.
