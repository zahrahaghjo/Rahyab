# Backend Layer 2: Authentication and passenger trips

This checklist breaks down the backend Layer 2 work for `feature/backend-auth-trips`. It is based on the assignment source at `C:\bootcamp\Project 1\source\پروژه_اول_نسخه_کامل.md`. That absolute path is local to the current machine; teammates should use the repository copies `PROJECT_BRIEF.md` and `REQUIREMENTS_MATRIX.md` for portable references.

## Scope

Implement backend login/logout/current-user behavior and passenger-owned trip reads. Do not add public registration or a driver login flow: the brief explicitly says they are unnecessary. Case creation and chat are later layers, but the auth and trip rules here must be reusable by them.

Existing foundation to reuse:

- `backend/app/models/user.py` already stores `password_hash`; do not add a plaintext password field.
- User roles currently use `passenger`, `agent`, and `admin`; use `agent` as the stored support-agent role.
- `backend/app/models/trip.py` already links a trip to a passenger and vehicle.
- `backend/app/database/session.py` provides the async SQLAlchemy session dependency.
- Standard error envelope and pagination utilities are already available in `backend/app/core/`.
- Alembic is configured under `backend/migrations/`.

## Ordered subtasks

| ID | Task | Depends on | Completion evidence |
|---|---|---|---|
| L2-BE-01 | Freeze auth contract and logout semantics | Layer 1 | API schemas, role names, token expiry, 401/403 behavior, and logout revocation decision are documented before implementation. |
| L2-BE-02 | Add auth Pydantic schemas | L2-BE-01 | Login request, token response, and current-user response validate inputs and expose no password/hash fields. |
| L2-BE-03 | Implement password hash/verify service | L2-BE-02 | Uses the existing `pwdlib[argon2]` dependency; login verifies hashes; tests prove raw password is never stored or returned. |
| L2-BE-04 | Implement JWT issue/decode helpers | L2-BE-01 | Tokens have `sub`, `iat`, and `exp`; expiry comes from settings; invalid signature, malformed subject, and expired token produce 401. |
| L2-BE-05 | Implement current-user and role dependencies | L2-BE-04 | Protected requests resolve the user from the token subject and apply current DB role/ownership checks; missing/invalid credentials return standard 401; insufficient role returns standard 403. |
| L2-BE-06 | Implement login and `GET /auth/me` | L2-BE-03, L2-BE-05 | Valid login returns bearer token and minimal user data; invalid username/password use the same generic 401; `/me` returns the authenticated user's ID, username, and role. |
| L2-BE-07 | Implement logout and token invalidation | L2-BE-04, L2-BE-05 | The team selects and documents one revocation strategy; after logout, the same bearer token is rejected. Migration is included if the selected strategy adds schema. |
| L2-BE-08 | Implement passenger trip list/detail | L2-BE-05 | `GET /trips` is passenger-scoped and paginated; `GET /trips/{trip_id}` cannot disclose another passenger's trip. |
| L2-BE-09 | Add auth/trip API tests | L2-BE-06, L2-BE-07, L2-BE-08 | Tests cover success, invalid/expired token, role, ownership, pagination, logout, and DB state where relevant. |
| L2-BE-10 | Document run and API behavior | All | Update `API_CONTRACT.md`, README commands, and test results with actual outcomes; no invented test accounts or results. |

## Logout decision (must be settled before L2-BE-07)

A stateless JWT cannot be revoked by the backend before its expiry. The existing API contract requires logout to invalidate the current session/token, so do not implement an endpoint that only returns success while the token remains accepted.

Recommended small-project approach: add a `token_version` integer to `users`, include its value as a JWT claim, compare it with the current user row on each authenticated request, and atomically increment it on logout. This invalidates all of that user's existing access tokens. Add an Alembic migration and a test proving the old token is rejected. If the team requires logout of only one device/session, use a `jti` revocation table instead and document cleanup/expiry behavior.

## Suggested file ownership

Keep to the current module layout; exact filenames can follow surrounding conventions:

```text
backend/app/modules/auth/
  router.py
  schemas.py
  service.py
  dependencies.py
backend/app/modules/trips/
  router.py
  schemas.py
  service.py
backend/app/core/
  security.py
backend/migrations/versions/
tests/backend/
  test_auth.py
  test_trips.py
```

Responsibilities:

- Router: HTTP input/output and dependency wiring only.
- Auth service/security helpers: password verification, token issue/decode, and login/logout rules.
- Auth dependencies: current principal and role guard.
- Trip service: passenger-scoped SQLAlchemy queries and pagination.
- Migration: only schema changes agreed for token revocation; never edit the already-applied initial migration.

## API contract target

Use `/api/v1` and the existing error envelope. No registration endpoint is needed for this brief.

| Endpoint | Access | Expected behavior |
|---|---|---|
| `POST /auth/login` | Public | Accept username/password; return bearer access token, expiry, and minimal user profile. Generic 401 for either invalid credential. |
| `POST /auth/logout` | Authenticated | Revoke the current session according to the chosen strategy; return 204 on success. |
| `GET /auth/me` | Authenticated | Return current user ID, username, and role; do not expose password hash or token internals. |
| `GET /trips` | Passenger | Return only the current passenger's trips using the shared page/page_size format. |
| `GET /trips/{trip_id}` | Passenger | Return the trip only if owned by the current passenger; use the agreed privacy-safe not-found behavior otherwise. |

Specify exact request/response Pydantic models and update `docs/API_CONTRACT.md` before exposing these routes.

## Acceptance checklist

- [ ] Password hash is persisted; plaintext password is absent from DB responses, logs, and API payloads.
- [ ] Token is signed, expires as configured, and invalid/expired tokens are rejected.
- [ ] Logout invalidates the token according to the documented strategy.
- [ ] All protected endpoints derive identity from the bearer token, never a caller-provided user ID.
- [ ] Passenger A cannot list/read passenger B's trip by changing a path/query/body ID.
- [ ] Role failures and ownership failures use the shared error response shape.
- [ ] Trip list uses the Layer 1 pagination contract.
- [ ] No public passenger registration or driver authentication endpoint is added without a new product decision.
- [ ] Alembic upgrade works on PostgreSQL if the logout strategy changes schema.
- [ ] Tests run with the project's test setup and actual results are recorded.

## Source references

- `C:\bootcamp\Project 1\source\پروژه_اول_نسخه_کامل.md`, page 3, lines 67–75: required seed accounts/trips, password hashing, login/logout, JWT authorization, IDOR prevention, token expiry, per-account drafts, and no public driver registration/in-app calls.
- Same file, page 4, lines 85–92: passenger returns to a case from their trips; case shows status/responder; initial passenger report is the first chat message. The last item is a later case/chat layer, but trip/auth responses must support this flow.
- Same file, page 13, lines 308–321: API-level pytest scenarios and database assertions; access-control scenario.
- Same file, page 15, lines 355–371: fresh-database delivery, documented seed/login/test commands, runtime versions, and actual results.
- The page images are in the source ZIP's `assets/` folder; use the PDF/Markdown page text above as the normative requirements for this backend layer.

## Dependency order

`L2-BE-01 → L2-BE-02 → L2-BE-03/L2-BE-04 → L2-BE-05 → L2-BE-06/L2-BE-07/L2-BE-08 → L2-BE-09 → L2-BE-10`.

The frontend can begin against agreed schemas after L2-BE-01, but backend authorization is the source of truth. Do not trust frontend route guards as access control.
