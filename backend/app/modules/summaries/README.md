# Support summaries — 10.8 B.1/B.2, 10.11, 10.12 and 10.17

This module generates, reads, edits and reviews a case summary and checks its source.
All policies and HTTP shapes below are provisional. The GET route is a proposed
contract extension. All four routes are mounted only in an isolated test app.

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

All operations require a signed-in `agent` currently assigned to the case,
with case status `in_progress`. There is no admin bypass. Send browser cookies
with `credentials: "include"`. POST and PATCH require an allowed Origin. Successful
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
  "is_stale": false,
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
| 409 | SUMMARY_VERSION_CONFLICT, SUMMARY_STALE, SUMMARY_NOT_EDITABLE, SUMMARY_CASE_STATE, SUMMARY_ACCESS_CHANGED, SUMMARY_SOURCE_CHANGED, SUMMARY_ALREADY_EXISTS, SUMMARY_CONTEXT_UNAVAILABLE, SUMMARY_INCOMPATIBLE |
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
ID for a full replacement of draft text inside a caller-owned transaction. `DraftUpdate` requires all three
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


## Editing and review (10.8 B.2)

`PATCH /api/v1/cases/{case_id}/summary` accepts a strict positive integer
`expected_version` and one or more of the three text fields. Example partial edit

```json
{"expected_version":1,"item_specifications":"Blue bag with a metal strap"}
```

Omit unchanged fields. Null, empty or whitespace-only text, wrong types and
extra keys (including status, IDs, timestamps and counts) return 422. The
storage column for the question allows null but the existing response schema
requires nonblank text. The service merges the supplied values into the
validated current summary and reuses the Unicode serializer. Exact equality
after authorization, version, state and freshness checks returns the current
row at the time of the read without writing or advancing the version. An
actual change returns a draft with the next version. The creator and original
source count stay unchanged.

`POST /api/v1/cases/{case_id}/summary/review` takes exactly two fields.
Choose one of these alternatives for the edited draft.

```json
{"expected_version":2,"decision":"approved"}
```

```json
{"expected_version":2,"decision":"rejected"}
```

Only fresh drafts may be edited, approved or rejected. Both mutations return
200 and the full GET shape. Review sets the status, UTC review time and
authenticated reviewer ID in the same versioned UPDATE. The reviewer can
differ from the creator after reassignment. Neither ID is returned. There
is no rejection reason column. Example after approval of the edited draft

```json
{
  "id":"a9b70bb0-603f-49ff-944b-e04ca945accb",
  "case_id":"4bb5e3b4-9c2b-47a8-88c9-7319b3412624",
  "item_specifications":"Blue bag with a metal strap",
  "missing_information":"جنس کیف مشخص نیست.",
  "suggested_question":"جنس کیف چه بود؟",
  "source_message_count":4,
  "version":3,
  "status":"approved",
  "is_stale":false,
  "created_at":"2026-12-29T10:00:00Z",
  "updated_at":"2026-12-29T10:02:00Z",
  "reviewed_at":"2026-12-29T10:02:00Z"
}
```

The HTTP service ends Auth's read transaction, then rechecks access in a
dedicated short write transaction. Commit follows successful deserialization.
Failures roll back. Never mix unrelated work into this request session.
The shared conditional update handles edit/edit, edit/review and review/review
races. Only one state change can consume the same version. No provider runs.

Proposed RTK Query mutation calls from an authorized support form, with
separate user actions for editing and reviewing. The hooks are pending
frontend integration.

```ts
const edited = await editSummary({
  caseId, body: {expected_version: current.version, item_specifications: description}
}).unwrap();

// After the agent has checked the returned draft and chosen approval.
const approved = await reviewSummary({
  caseId, body: {expected_version: edited.version, decision: "approved"}
}).unwrap();
```

Keep unsaved text on conflicts. Refresh with GET before reconciling changes.
Do not retry automatically with a newer version. Disable editing and review
when `is_stale` is true or status differs from draft.

## Stale detection (10.12)

The same SQL predicate drives generation and a filtered COUNT for the case.
Only completed public passenger, agent and assistant messages qualify.
Internal notes, system events, other cases and failed, cancelled or streaming
assistant replies are excluded. Completing an assistant reply makes it count.
Driver data is never queried. The historical count includes all eligible
turns before prompt trimming. Editing and review never reset it.

GET reads the summary and the count comparison in a single SELECT after
authorization. It fetches no message bodies, runs no AI, and rolls back
the read transaction. The provisional `is_stale` flag is true for stored
stale status or a count difference in either direction. Status always reports
the stored decision. Example response fragments after one new eligible turn

| Stored state | GET fields | Effect |
| --- | --- | --- |
| Unmarked draft | `{"status":"draft","version":1,"source_message_count":4,"is_stale":true}` | Block edit and both reviews |
| Marked draft | `{"status":"stale","version":2,"source_message_count":4,"is_stale":true}` | Remain stale even if counts match again |
| Approved | `{"status":"approved","version":3,"source_message_count":4,"is_stale":true}` | Preserve review and version |
| Rejected | `{"status":"rejected","version":3,"source_message_count":4,"is_stale":true}` | Preserve review and version |

For valid requests, check access and case state before summary lookup.
Missing, incompatible or ambiguous summaries fail before version validation.
An unexpected version takes precedence (409 SUMMARY_VERSION_CONFLICT).
A matching version on a stored non-draft retains the existing 409
SUMMARY_NOT_EDITABLE, including explicit stale status. A draft whose count
differs returns 409 SUMMARY_STALE even for an identical PATCH. No rejected
request attempts to persist a mark. Every actual UPDATE checks the count
again in SQL alongside case, summary ID, draft status and version. A failed
conditional edit or review rereads the snapshot to distinguish a newly
visible source change from a competing write.

### Explicit marking and Chat coordination

For an authorized support workflow use a separate caller-owned transaction.
Flush intended message changes before checking. There is no new HTTP route.

```python
from app.modules.summaries.service import mark_stale

async with session_factory.begin() as session:
    result = await mark_stale(session, case_id, summary_id, agent_id, expected_version)
```

Only a mismatched draft transitions to stale, with one version increment.
The conditional write preserves all text, creator, review data and source
count. Fresh and finalized rows and repeated checks of an already marked
version are unchanged. A competing write or old token yields a conflict.
GET and rejected mutations never commit this transition themselves.

Coordinate the following hooks with Chat (member 3) before enabling immediate
marking. Hold the exclusive case lock through commit. In
`chat/attempts.py` after `save_passenger_message` succeeds for a newly
inserted question, and inside `finish` after flushing a completed reply,
check the summary in the same transaction. Apply the same rule after future
public agent inserts or changes to eligibility. Skip replays, missing
summaries and ineligible writes. A trusted Chat adapter should use
`repository.current` then `repository.mark_stale` under that lock with
the actual snapshot. Never impersonate an agent or expose summary data to
the passenger. Agree on legacy and ambiguous row handling before wiring it.
There are no listeners, workers or Chat changes in this module.

### Limitations and future decisions

- Chat locks the case in the current passenger and finalization paths but
  does not reliably advance Case.revision. Case.assignment_version tracks
  handoffs and CaseSummary.version only tracks summary writes. A COUNT can
  detect net additions and removals. Same-count edits, replacements, ordering
  changes or temporary differences can escape detection. Computed flags can
  clear when the count returns to baseline. Message UUIDs and creation times
  are not stored as a source snapshot. Approve a dedicated public conversation
  revision or ordered source fingerprint with the lead and Chat.
- PostgreSQL shared case locks serialize with cooperating exclusive writers.
  The SQL predicate only sees committed changes visible to that statement and
  the transaction's own writes. Writers outside the lock protocol can still
  race. SQLite tests do not establish PostgreSQL locking behavior.
- POST generation still returns SUMMARY_ALREADY_EXISTS for every existing
  row. No stale or rejected summary can be regenerated or reopened here.
  Agree on an explicit authorized revision workflow with the lead, Cases and
  frontend. Preserve the prior text, edits, decisions and source identity in
  history before superseding a version. Capture summary ID, version, source
  and assignment before generation and recheck all after the provider returns
  using the guard below. Never reset versions or silently replace a row. There is no
  immutable history, unique per-case constraint or durable generation key.
  Concurrent initial requests can both call AI.
- Confirm assigned-only access and case state with member 2, review policy,
  uniqueness and storage with member 1, and GET, error codes, response flag
  and draft recovery with member 6. Coordinate the shared contract and router
  registration above before production use.

## Delayed responses (10.17)

### First successful persistence wins

The existing generation endpoint creates only the first summary. The
snapshot and insertion stages above already reject an existing row before
provider selection and again before insertion. There is no request ordering
column. Concurrent calls may both reach the provider. A later request can
finish first. The first successful insert wins regardless of start order.

| Time | Operation | Durable state |
| --- | --- | --- |
| 1 | A reads an authorized case without a summary, releases its transaction and waits for AI | Absent |
| 2 | B starts, finishes and commits | Draft v1 |
| 3 | Agent edits the description and question with expected version 1 | Edited draft v2 |
| 4 | Agent approves version 2 | Approved v3 with reviewer and UTC timestamp |
| 5 | A finally returns and finds B's row under the case lock | 409 SUMMARY_ALREADY_EXISTS, approved v3 unchanged |

The same rule applies to rejected and stale rows. No conflict invokes AI
again, deletes a row or promotes a draft. The summary version increments
only through the existing conditional mutation paths.

### Revalidation and cancellation

- Keep case ID, authenticated agent ID, assignment version, the expected
  absence of a summary and the full ordered source in request-local memory.
  The source contains ordered message IDs and the validated case, role and
  text of every eligible turn. Eligibility changes alter membership.
  Only selected public text with role labels and the prompt reach AI.
  Trimming to 180 tokens does not truncate the comparison.
- End Auth's transaction before the provider scope. Use the existing
  bounded retry policy for verified safe network and timeout failures.
  The parser rejects malformed results. Provider failures produce the
  existing safe 503 errors before any write. Cancellation propagates through
  provider cleanup and retry backoff. A pending asyncio cancellation after
  cleanup also discards a result returned by a provider that swallowed
  CancelledError. A browser abort need not cancel server execution.
  Cancellation racing a commit can leave a committed result. Reload with GET.
- Call `service.revalidate_generation` first inside the fresh write
  transaction. PostgreSQL uses the existing case FOR UPDATE lock and shared
  user and message locks. The offline SQLite driver ignores FOR UPDATE, so
  BEGIN IMMEDIATE reserves its single writer before the final reads. This
  short reservation serializes even unrelated SQLite writes. It ends on
  commit or rollback and never spans the provider call.
- Recheck case assignment, agent role, case state and assignment version
  before inspecting summaries. Final assignment loss or a changed assignment
  version yields SUMMARY_ACCESS_CHANGED, role loss yields FORBIDDEN and a
  disallowed case state yields SUMMARY_CASE_STATE. Cases must increment
  assignment_version on **every** handoff, including a return to the same
  agent. The current Cases API covers passenger creation and reads only.
- An existing summary takes precedence over source changes for initial
  creation. Otherwise compare the entire source with a fresh query.
  SUMMARY_SOURCE_CHANGED covers changed text, order, replacement IDs,
  additions and removals, including turns omitted from the prompt.
  Internal notes and other cases are irrelevant. Invalid source context
  yields SUMMARY_CONTEXT_UNAVAILABLE. Changes reversed between reads are
  invisible without a dedicated revision. The count-based flag used after
  persistence still has the limitations described in 10.12.
- For future revisions supply the original SummaryResponse as
  `expected_summary`. Its ID, version and status are required. The guard
  refreshes cached rows, checks identity (SUMMARY_NOT_FOUND) and rejects
  version or status drift (SUMMARY_VERSION_CONFLICT). It grants no right
  to regenerate. The future writer must preserve history, enforce the
  authorized lifecycle and atomically compare the original case, ID,
  version and status in its write within the same transaction. Initial
  generation always passes None, which requires absence.

### Integration handoff

**Frontend (member 6).** Follow `frontend/src/api/baseApi.ts` and
`casesApi.ts` with injected RTK Query endpoints and cookie credentials.
Use a separate support summary type. The current passenger CaseSummary
describes a case list entry. Keep the saved snapshot separate from the
editable buffer, keyed by account, case and summary ID. Capture the base
version, local edit counter and request ID on dispatch. Ignore results
from an obsolete account, case, request or older version. A fresh request
can change is_stale without changing the version. Never replace a dirty
form after a later keystroke. The server cannot see unsaved browser edits.
On 409 keep the buffer and fetch current state separately. Reconcile
SUMMARY_VERSION_CONFLICT or SUMMARY_ALREADY_EXISTS with the agent.
SUMMARY_STALE or SUMMARY_SOURCE_CHANGED requires reviewing the changed
conversation. Disable writes on stale or finalized rows. On loss of access
stop requests and hide protected data. Verify out-of-order reads and
mutations with two browsers before release.

**Chat and Cases (members 3 and 2).** In `chat/attempts.py`, prepare
checks AI ownership before a new attempt and may replay an existing attempt.
`chat/response.py` checks assignment before yielding deltas and polls
during slow reads. Finish locks the case and reply, checks assignment
version, and leaves settled rows alone. Polling permits a retry attempt
or an already buffered delta to race a takeover. Coordinate immediate
cancellation on claim, recheck ownership before provider retries, and
verify late callbacks and replay ordering against the reply ID. The SSE
client should discard deltas for a superseded stream and refetch terminal
state. Use the same case lock for changes to message eligibility and wire
the stale hooks above. No Chat, Cases or frontend changes ship here.

**PostgreSQL verification.** The protocol assumes READ COMMITTED and
cooperating writers. Run the simultaneous insert and delayed edit tests
on an isolated database. The latter uses FOR UPDATE NOWAIT during the
provider wait to verify release of the snapshot locks. Check the sole
committed row after the late response. SQLite cannot establish those
PostgreSQL guarantees. Coordinate a current-row uniqueness rule with the
lead before supporting writers outside this protocol.

## Verification

Run `pytest backend/tests/test_summary_delayed.py backend/tests/test_summaries.py backend/tests/test_summary_versions.py backend/tests/test_summary_review.py backend/tests/test_summaries_postgres.py tests/backend/ai`
in mock mode. The review module includes TestStaleDetection. File-backed
SQLite uses independent sessions and controlled interleavings. PostgreSQL
variants require an isolated disposable asyncpg TEST_DATABASE_URL and use
random test schemas. They skip without that configuration. Run both test
roots explicitly with `pytest tests/backend backend/tests`.
