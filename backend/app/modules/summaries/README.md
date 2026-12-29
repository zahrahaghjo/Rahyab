# Support summaries — 10.8 Phase B.1 and 10.11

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

## Optimistic draft versions (10.11)

The existing non-negative integer column is a concurrency token for one current
row. Creation explicitly starts at 1 even though the database default is 0.
GET, duplicate generation, failed generation and rejected writes do not advance
the version. Compatible legacy rows at 0 remain readable. Changing them requires
a team-approved conversion. Multiple rows are ambiguous and remain untouched.

Use the internal `service.update_draft` operation with the authenticated actor
ID. No editing or review route is registered. `DraftUpdate` requires all three
validated text fields and a strict positive integer `expected_version`. Missing
values, booleans, floats, strings, zero, negatives and extra fields are invalid.
Only the text columns, the server-managed version and the existing automatic
update timestamp can change. Every accepted write advances the version once,
even if the submitted text is identical.

Example for a fresh session with a previously read version of 1

```python
from app.modules.summaries.schemas import DraftUpdate
from app.modules.summaries.service import update_draft

change = DraftUpdate(
    expected_version=1,
    item_specifications="Blue bag with a striped strap",
    missing_information="Material unknown",
    suggested_question="What material is the bag made of?",
)
async with session_factory.begin() as session:
    updated = await update_draft(session, case_id, summary_id, agent_id, change)
# After commit the new version is 2. Reusing change now raises a conflict.
```

The caller owns commit and rollback. Auth may already have opened a transaction
through autobegin. In that case use the request session directly and commit
only the intended unit of work. Roll back on failure, including cancellation,
and translate commit failures to safe storage errors at that boundary. Do not
nest another begin or mix pending summary ORM writes into this session. The
service disables autoflush and rejects pending summary changes before refreshing
cached rows. Use returned values after commit instead of expired ORM attributes.
Keep the transaction short and free of provider calls.

PostgreSQL takes shared locks on Case then User before reading the summary.
They permit competing readers and block reassignment, closure and role changes
through the write. The final UPDATE requires matching case ID, summary ID,
draft status and expected version. SQL adds one to the stored version and
RETURNING refreshes the session. A preliminary read alone cannot prevent races.
At READ COMMITTED, if two callers submit version 1, one can commit version 2.
The other gets no matching row and cannot replace the winning data.

An outdated or future version raises an AppException mapped to HTTP 409 by
the existing handler. The caller should preserve its draft and fetch the
current summary before reconciling changes. The conflict leaves the transaction
usable. Release locks promptly.

```json
{"error":{"code":"SUMMARY_VERSION_CONFLICT","message":"The summary has been modified. Refresh and try again.","details":null}}
```

An inaccessible case is rejected before summary lookup. A missing or mismatched
summary returns SUMMARY_NOT_FOUND (404). Legacy zero, malformed or ambiguous
rows return SUMMARY_INCOMPATIBLE (409). Non-drafts return SUMMARY_NOT_EDITABLE
(409) for a matching positive version.

### Integration boundaries

- Future PATCH should merge allowed fields with the selected draft while
  retaining the client's expected version. Review needs a separate authorized
  transition with the same conditional increment and server-set reviewer data.
- Case.revision tracks general case changes. Case.assignment_version tracks
  handoffs. CaseSummary.version only protects the summary. Stale detection
  (10.12) still needs a reliable public source indicator. For delayed generation
  (10.17), capture the original summary ID and version before calling AI,
  recheck source and assignment afterward, then use that original token.
- This updates one row in place. It cannot reconstruct earlier text, identify
  each editor or prove the exact source from a message count. The state machine
  calls for prior versions or sufficient audit metadata. Agree with the lead
  on history storage, source identity, legacy conversion and database constraints
  before enabling public updates. All writers must honor the version predicate.

## Verification and remaining team decisions

Run `pytest backend/tests/test_summary_versions.py backend/tests/test_summaries.py tests/backend/ai` with development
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
- Public editing, regeneration, review, immutable history, stale detection
  (10.12) and delayed regeneration handling (10.17) require separate work.
