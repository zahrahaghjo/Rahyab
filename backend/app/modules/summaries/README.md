# Support summaries — 10.8 Phase B.1

This module creates and retrieves the first summary of an assigned case.
All policies and HTTP shapes below are provisional. The GET route is a proposed
contract extension. Both routes are mounted only in an isolated test app.

## Integration

After the lead and frontend owner approve the contract, add these two lines
to `backend/app/api/v1/router.py` alongside the other imports and registrations.

```python
from app.modules.summaries.router import router as summaries_router

api_router.include_router(summaries_router)
```

The application already adds `/api/v1`. Tests use a fresh `create_app()` and
`app.include_router(router, prefix="/api/v1")` without modifying shared routes.

- `router.py` uses Auth's session, cookie and role dependencies. `schemas.py`
  limits the request and response fields.
- `service.py` owns the provisional assignment check, transactions, error
  mapping and [Phase A](../../ai/README.md) integration.
- `repository.py` loads eligible messages and validates the storage format.

## Provisional API

Both operations require a signed-in `agent` currently assigned to the case,
with case status `in_progress`. There is no admin bypass. Send browser cookies
with `credentials: "include"`. POST requires an allowed Origin. Successful
responses use `Cache-Control: no-store`.

```http
POST /api/v1/cases/4bb5e3b4-9c2b-47a8-88c9-7319b3412624/summary
Origin: http://localhost:5173
Content-Type: application/json

{}
```

Omit the body or send an empty object. Extra fields are forbidden. The first
successful insert returns 201. Repeating POST for any existing summary returns
409 before provider selection. A client recovering from a lost response should
use GET. GET returns 200 with the stored summary and never runs the model.

```http
GET /api/v1/cases/4bb5e3b4-9c2b-47a8-88c9-7319b3412624/summary
```

Example response with synthetic mock data

```json
{
  "id": "a9b70bb0-603f-49ff-944b-e04ca945accb",
  "case_id": "4bb5e3b4-9c2b-47a8-88c9-7319b3412624",
  "item_specifications": "نمونهٔ آزمایشی: کیف با بند راه‌راه",
  "missing_information": "جنس کیف مشخص نیست.",
  "suggested_question": "جنس کیف چه بود؟",
  "source_message_count": 4,
  "version": 1,
  "status": "draft",
  "created_at": "2026-12-29T10:00:00Z",
  "updated_at": "2026-12-29T10:00:00Z",
  "reviewed_at": null
}
```

Errors use the shared `error.code`, `error.message` and `error.details` envelope.

| HTTP | Codes |
| --- | --- |
| 401 | UNAUTHORIZED |
| 403 | CSRF_VALIDATION_FAILED, FORBIDDEN |
| 404 | CASE_NOT_FOUND (also unassigned or assigned elsewhere), SUMMARY_NOT_FOUND |
| 409 | SUMMARY_CASE_STATE, SUMMARY_ACCESS_CHANGED, SUMMARY_SOURCE_CHANGED, SUMMARY_ALREADY_EXISTS, SUMMARY_CONTEXT_UNAVAILABLE, SUMMARY_INCOMPATIBLE |
| 422 | VALIDATION_ERROR |
| 503 | AI_TIMEOUT, AI_INVALID_RESPONSE, AI_PROVIDER_ERROR, SUMMARY_STORAGE_ERROR |

## Snapshot and insertion

1. Use the request session opened by Auth. Read the case and user under shared
   locks, reject an existing summary, then select completed public passenger,
   agent and assistant messages ordered by creation time and UUID. Keep ordered
   IDs local and pass original case IDs, roles, visibility, stream status and
   text to `build_case_context`. No case description, notes, system events or
   driver tables enter generation. Sensitive material typed into public text
   still needs upstream handling. End the read-only transaction with rollback
   before provider selection. Use a dedicated request session without other work.
2. Open `open_provider(operation="summary")` and call `generate_summary` with
   the authorized UUID. Phase A manages the entire 180-token input, validation
   and safe retries. In mock mode the provider returns the fixed example above
   regardless of the report. It exercises persistence without assessing model
   quality. Use test data in mock deployments since the synthetic draft is saved.
3. In a fresh transaction take the PostgreSQL case row lock for update. Read
   current columns directly, recheck role, assignment, assignment version,
   status and summary absence. Compare ordered message IDs and the validated
   public turns again. Chat does not consistently advance the general case
   revision. On mismatch discard the result. Insert, flush and validate the
   response before commit. Failures before commit roll back. Cancellation
   propagates. A disconnect after commit cannot undo a saved draft.

Store the two fields `item_specifications` and `missing_information` as Unicode
JSON in `CaseSummary.content`. Keep `suggested_question` in its own column.
The creator is the authenticated agent, review fields are null, version is 1
and status is draft. Count all eligible turns before trimming. Incompatible
legacy content or multiple rows produce 409 on GET without modifying any row.

## Verification and remaining team decisions

Run `pytest backend/tests/test_summaries.py tests/backend/ai` with development
dependencies and mock mode. SQLite exercises controlled overlapping requests.
For actual competing writes, set `TEST_DATABASE_URL` to an isolated disposable
PostgreSQL database using asyncpg and run `pytest backend/tests/test_summaries_postgres.py`.
The fixture creates and drops its own random schema. Never use shared databases.

- Confirm assignment policy with Cases, storage and uniqueness with the lead,
  and retrieval with the frontend owner before registration.
- At PostgreSQL READ COMMITTED, cooperating writers serialize on the same case
  lock. Two requests can still both call AI. There is no durable generation
  key or unique case-summary constraint. Other writers must follow the lock
  protocol, including Chat when changing message eligibility.
- Confirm a reliable public history revision with Chat. This implementation
  compares two snapshots and cannot detect every transient change. It does
  not mark later changes stale after insertion.
- Editing, regeneration, review, version history (10.11), stale detection
  (10.12) and delayed regeneration handling (10.17) require separate work.
