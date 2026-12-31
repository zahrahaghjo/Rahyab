# Support summary integration

All four operations are mounted in FastAPI. GET and explicit regeneration
are provisional extensions pending team confirmation. The current policy
requires the assigned agent and an in_progress case even for reads. Admin
and passenger roles have no access. Cases still needs a claim route.

## Browser contract

Use `frontend/src/api/baseApi.ts` with credentials included. Sign in through
POST /api/v1/auth/login. The browser sends the HttpOnly rahyab_access_token
cookie and an allowed Origin on writes (local default http://localhost:5173).
Send application/json. Successful responses use Cache-Control no-store.

| Method and path | Example JSON body | Success |
|---|---|---|
| GET /api/v1/cases/{case_id}/summary | none | 200 |
| POST /api/v1/cases/{case_id}/summary | `{}` or omitted | 201 |
| PATCH /api/v1/cases/{case_id}/summary | `{"expected_version":1,"item_specifications":"Bag with broken buckle"}` | 200 |
| POST /api/v1/cases/{case_id}/summary/review | `{"expected_version":2,"decision":"approved"}` or decision `"rejected"` | 200 |
| POST /api/v1/cases/{case_id}/summary | `{"regenerate":true,"expected_version":3}` | 201 |

All successful calls return the same shape. Example draft

```json
{
  "id":"a41ac9b7-b68f-47ad-ab6b-79a229a02176",
  "case_id":"b7a29432-67c4-48b3-a588-685f551e1960",
  "item_specifications":"Navy bag with a broken buckle",
  "missing_information":"Material unknown",
  "suggested_question":"What material was the bag made of?",
  "version":1,"status":"draft","is_stale":false,"source_message_count":3,
  "created_at":"2026-01-02T10:00:00Z","updated_at":"2026-01-02T10:00:00Z",
  "reviewed_at":null
}
```

Send the last observed positive integer version. PATCH accepts one or more
nonblank text fields from the three shown above. Omit unchanged fields.
An identical edit keeps its version. A change or review increments it once.
Only fresh drafts can be edited or reviewed. Status is draft, stale, approved
or rejected. Always check is_stale independently, including on reviewed rows.

Example error

```json
{"error":{"code":"SUMMARY_VERSION_CONFLICT","message":"The summary has been modified. Refresh and try again.","details":null}}
```

| HTTP | Client action |
|---|---|
| 401 | Reauthenticate and isolate previous account data. |
| 403 | Check role and Origin. Never bypass access checks. |
| 404 | SUMMARY_NOT_FOUND on GET allows creation. CASE_NOT_FOUND means unavailable or unassigned. |
| 409 | Refetch on SUMMARY_VERSION_CONFLICT, SUMMARY_ALREADY_EXISTS, SUMMARY_CURRENT, SUMMARY_NOT_EDITABLE, SUMMARY_STALE or SUMMARY_SOURCE_CHANGED. Stop on SUMMARY_ACCESS_CHANGED or SUMMARY_CASE_STATE. Escalate SUMMARY_INCOMPATIBLE. SUMMARY_CONTEXT_UNAVAILABLE requires usable passenger input. |
| 422 | Correct invalid fields using error.details. |
| 503 | AI_TIMEOUT, AI_INVALID_RESPONSE, AI_PROVIDER_ERROR or SUMMARY_STORAGE_ERROR. Keep the conversation and draft available. GET before a manual retry if the outcome is uncertain. |
| 500 | Show a generic error and refetch before retrying. |

## Frontend owner

SupportDashboardPage.tsx and SupportCasePage.tsx under frontend/src/pages
use features/cases/agentFixtures. Replace fixture IDs with authorized case
UUIDs. The case-summary-section currently shows the passenger description.
Add a separate SupportSummary type and RTK Query endpoints via baseApi.
The passenger CaseSummary type in features/cases/types.ts is unrelated.

Fetch on open, show loading, empty, error and ready states. Poll or invalidate
on message and assignment updates. Keep unsaved values and their base version
keyed by account and case. On conflict show server and local text separately.
Never silently advance a dirty form's version. Disable concurrent submits.
Offer explicit regeneration for rejected or stale summaries only, with a
warning that manual text stays in history and is excluded from AI input.
Replace the displayed ID and version after success. No history endpoint exists.
Clear support cache on logout or access loss. Render text safely.

## Persistence and coordination

Generation reads ordered eligible message IDs and content, rolls back Auth's
read transaction, calls AI, then rechecks role, assignment_version, status,
summary identity/version/status and the entire eligible source under the
case write lock. Each generation appends a row with a new UUID and increasing
case-wide version. The highest version is current. A tie fails closed.
Version zero is read-only. Prior rows retain edits and reviewer metadata.
PATCH and review update the current draft with a conditional SQL update.
This preserves superseded drafts, not an audit log of every keystroke.

GET only computes staleness from eligible message count or explicit stale
status. The caller-owned service.mark_stale can persist a stale draft once.
Chat does not invoke it. Same-count edits after persistence can go undetected.
Case.revision is not a public message revision. Coordinate a dedicated source
revision on Case and CaseSummary with Chat and the migration owner. Advance it
on every public eligibility, content or ordering change in the same transaction.

All writers must lock the case first. Concurrent generators can both call AI
but only one matching snapshot may append. Confirm the highest-version policy
for legacy data and add a unique (case_id, version) constraint after checking
existing rows. Durable single-flight billing would require an attempt record.
SQLite tests use BEGIN IMMEDIATE for final generation. Run the PostgreSQL
tests against a dedicated test database before relying on row locks.

See [AI setup and offline verification](../../ai/README.md).
