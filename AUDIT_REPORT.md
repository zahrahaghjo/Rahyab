# RahYab End-to-End Audit Report

Date: 2027-01-02
Source specification: `/Users/zohre/Downloads/پروژه اول.pdf` («یک وسیله، دو مسافر», 19 pages)
Repository: `/Users/zohre/Desktop/Rahyab` (`develop`, commit `df85186` plus the fixes below)

## 1. Executive Summary

The platform is functional end to end and the core business invariants hold. The complete
browser scenario from page 13/15 of the PDF was executed against a live isolated Vite +
Uvicorn + PostgreSQL stack with the deterministic mock LLM: passenger registration of a lost
item, AI follow-up, escalation during streaming, agent claim, driver report creation,
search/matching, reservation, reassignment with preserved draft, delivery, passenger
confirmation, and isolation of a second passenger. A second scenario covered a second
passenger and trip, a similar but physically different item, an unmatched driver report, and a
cancelled reservation followed by a new reservation.

Five concrete defects were found and fixed:

1. A backend crash during an AI stream left the assistant reply permanently `streaming`
   (`STREAM_ACTIVE` / `NOT_RETRYABLE`) until manual intervention.
2. Reservation and cancellation outcomes were not shown to the passenger in their own chat,
   although the PDF (p. 7) requires the passenger to see the result without the reason.
3. Editing an active driver report did not update the canonical physical item, so matching
   results did not change after the edit.
4. Editing a canonical item overwrote the copied details of merged historical reports.
5. `GET /cases/{id}` preferred a stale cancelled reservation over a newer active reservation
   when a case had multiple reservations, breaking the support reservation panel.

Additional frontend defects fixed: the `GeneratedText` reveal interval (2 failing tests),
passenger chat drafts not being account-scoped/persisted across token expiry/reload, and stale
`FoundItem` cache after active report edits.

Remaining limitations are delivery/process related rather than core business functionality:
real-provider live smoke was not run (no API key available; offline configuration checks
passed), README team names are still not filled in, and the historical `RESULTS.md` acceptance
table still has its previous TODO/Not run row. Final readiness is **READY FOR TEAM TESTING**.

## 2. Requirements Coverage

Status legend: **PASS** = implemented and verified by executed test/browser/DB check;
**PARTIAL** = implemented but an acceptance detail or manual verification is missing;
**NOT TESTED** = no reliable runtime verification exists.

| PDF page | Requirement | Frontend | Backend | Database | Tests / evidence | Status |
|---|---|---|---|---|---|---|
| 1–2 | One physical item cannot be promised to two passengers; competing case remains open | Passenger/agent pages; reservation panel | `reservations/service.py` locks case+item; partial unique indexes; `cases/service.py` | `reservations` active unique indexes on item and case; item status constraint | `test_reservations_postgres.py` (concurrent reservation + claim, DB assertions), live API concurrency probe, browser scenario | PASS |
| 3 | Password hashes, login, logout, JWT expiry, role/ownership checks | `LoginForm`, `AuthProvider`, `ProtectedRoute`, `useScopedDraft` | `auth/security.py`, `auth/dependencies.py`, `auth/router.py` | `users` role/username constraints; password hash never returned | Backend auth/chat access tests; frontend `auth.integration.test.tsx`; live invalid-login/401 checks | PASS |
| 3 | Passenger cannot read another passenger's trip/case/messages, internal notes, or claim a case; changing IDs in URL/body fails | Route guards; error states; no data on 404/403 | Case/message ownership checks, `require_roles`, agent assignee checks on mutations | Foreign keys, ownership filters in services | Backend isolation tests; live API: B messages/case 404, B create with A trip 404, passenger internal notes 403, claim 403; browser Passenger B 404/no description | PASS |
| 3 | Expired token asks login and draft is kept only for the same account | `AuthProvider` 401 handler clears session; `useScopedDraft` keys by account+case; `ChatThread` now uses it | 401/403 JSON envelope; cookie path/clear | Drafts in browser localStorage per account/case | Frontend auth/draft tests + new `ChatThread` regression; browser draft-preservation after reassignment | PASS |
| 3 | No public signup/driver login/in-app calls | No signup/driver routes | Roles only `passenger/agent/admin`; agents record driver info | `users` role constraint | Code inspection + seed/API tests | PASS |
| 3 | One-command idempotent seed with two passengers, two agents, shared vehicle trips 19:24 and 19:51, different-vehicle trip per passenger, four independent chats, extra case | Agent/passenger seed pages render seed data | `seed.py` resets passwords/roles and creates required records | Seeded and queried live in isolated DB | Ran `python seed.py` on empty migration DB: 2 passengers, 2 agents, 3 vehicles, 4 trips, 5 cases, 1 report | PASS |
| 4 | Select trip, create report, tracking code, first report first message, status and current responder visible | `TripsPage`, `NewCasePage`, `CaseDetailPage`, `ChatThread` | `POST /cases` transactional case+initial message; tracking code; case detail | Unique `cases.tracking_code`; messages ownership | Backend `test_cases.py`; browser created case `RY-924633` and showed AI reply/status | PASS |
| 4 | SSE streaming, stop, retry, escalate during stream; safe Markdown; Enter send, Shift+Enter newline, empty send disabled | `ChatThread`, `chat.ts`, `GeneratedText`, `SupportCasePage` (`skipHtml` Markdown) | `chat/router.py`, `attempts.py`, `response.py`; cancellation on assignment; `stream_follow_up` | `messages.stream_status` and `chat_attempts` | `test_chat_postgres.py` (stream/retry/takeover/four chats), frontend `chat-thread-retry.test.tsx`, browser escalated during second stream (`streamingStillVisible: 0`), generated text tests pass | PASS |
| 4 | Waiting/mine/closed queues, tracking-code search, item-type filter, separate reply/note inputs, loading/empty/error states | `SupportDashboardPage`, `AgentCaseQueue`, `SupportCasePage`, `AgentInternalNotesPanel` | `GET /cases` queues/filters; `POST /messages`, `/internal-notes` | Indexed case fields; message `visibility` constraint | Backend support case/chat tests; frontend support integration tests; browser search by tracking code and claim | PASS |
| 4 | Message and assignment changes visible in two browsers within 2 seconds without refresh; support draft survives | `api/realtime.ts`, `RealtimeProvider`, realtime hooks; `SupportCasePage` draft hooks | Transactional outbox `record_event`, relay, authenticated SSE `/events/stream`; role filtering | `realtime_events` outbox/sequence/visibility | Browser measured 394 ms reserve message and 292 ms handover confirmation; frontend realtime UI tests; backend event tests; draft preserved after reassignment | PASS |
| 5 | Only current agent replies; one concurrent claim winner; claim stops active stream; opening chat alone does not; rejected agent draft preserved | `SupportCasePage` disables old-agent write and keeps draft; `ChatThread` does not stop on open | Row-locked claim/assign; assignment version checked under lock; `finish` and stream monitor cancel on assignment | `cases.assignment_version/revision`, `case_history` | Backend concurrent claim + stream takeover tests; browser two-agent reassignment; old agent API reply returned 404 | PASS |
| 5 | Duplicate message request with same ID stores once and invokes AI once; new ID is new message; retry does not reinsert question | `ChatThread` reuses creation/message id and retries assistant by ID; `NewCasePage` reuses creation key | `POST /chat/stream` idempotency via `chat_attempts`; insert-on-conflict; retry route | Partial unique `messages(case_id, client_message_id)`; `chat_attempts` unique source | `test_chat_postgres.py`; live API duplicate stream probe (2 requests → 1 passenger row, 1 AI completion); browser first stream + follow-up | PASS |
| 6 | Driver report fields, unique code, required vehicle, edit, code search, vehicle/item-type/status filters | `DriverReportForm`, `FoundItemsPage`, `ReportRow` | `found_items/router.py` + service; unique report code | `found_reports.tracking_code` unique; `found_items` required vehicle migration | Backend `test_found_items.py` + `test_sql_injection_inputs.py`; browser created/search/details for `F-299519`; vehicle filter UI tests | PASS |
| 6 | Explainable similar reports, refresh after edit, retain unmatched items, private marker support-only and never in AI/passenger APIs | `ReportComparison`, `PrivateDriverClue`, `MergedReportHistory`, `ReservationPanel` | Ranking/reasons in `found_items/service.py`; jitter-free private marker in support response schema only; AI context filters public messages only | `found_items.private_marker`; report/item links | Backend matching/privacy/AI-isolation tests; browser showed private clue + «دلیل تطابق»; live API edit updated match score 60→100; new regression tests for edit sync and history | PASS (fixed) |
| 7 | Reasoned reserve/cancel/close; current-assignee authorization; delivered item terminal; passenger sees result without reason | `ReservationPanel` requires reason/reason; chat renders system outcomes | `reservations/service.py` validates active assigned agent, locks item/case, terminal status; system public messages added | Reservation status/reason/timestamps; item status check; history events | Backend reservation lifecycle tests; live API reserve/cancel messages with secret reasons absent; browser reserve + handover; `test_close_without_handover_notifies...` | PASS (fixed) |
| 7 | One active reservation under concurrency; reassignment preserves reservation/history; safe repeated handover; close releases item | `ReservationPanel`, history list, passenger chat | Atomic handover; replay key handling; close-without-handover cancels active reservation in same transaction; active-reservation-first selection fixed | Partial unique indexes + check constraints; history FK | `test_reservations_postgres.py` on PostgreSQL 16; live concurrent reserve 1×201/1×409; live cancel→reserve→replay cancel; live close/reserve replay; browser handover history | PASS (fixed) |
| 8 | Support-only summary with facts, ambiguity, suggested question; model gets only current case public chat; edit/approve/reject; 180-token estimator including system prompt; stale/late protection | `SupportSummaryPanel` with edit/save/review/regenerate and account-scoped draft; stale badge | `summaries/service.py` revalidates source/assignment/version under lock; `ai/summary_context.py`, `ai/tokens.py`; public completed messages only | `case_summaries` version/status/source count constraints | All `test_summaries*.py` + `tests/backend/ai/test_summary_context.py`; live API generated draft, edited v2, new passenger message made it stale, regenerated v3 with corrected navy | PASS |
| 9 | Four independent mock streams in ~4s while support reads/saves one note; offline no-key; interruption preserves report and shows incomplete; retry/escalate; metrics | `ChatThread`, support panel unaffected | Deterministic `MockProvider` four chunks/1s; `stream_follow_up`; `ChatResponse` logs first delta/total/requests/tokens | `messages` + `chat_attempts` persisted; outbox events | Backend `test_chat_postgres.py::test_four_chats_while_agent_saves_note`, metrics tests, mock timing tests; browser observed initial 4.066 s stream and interrupted second stream; live crash/restart test (now recovers) | PASS (fixed recovery) |
| 10 | Explicit duplicate-report merge; every code resolves canonical item/status/history; similarity alone insufficient; unrelated vehicle report separate; stale pre-merge reservation rejected; conflicting active reservations rejected | `DuplicateReportMerger`, `MergedReportHistory`; merge notice preserves codes | `merge_reports` explicit confirm, stable locking, alias resolution, preserved merged rows/reason/actor/time; reservation canonicalization | Self-ref FKs/check constraints; merge consistency constraint; item alias FK | Backend merge success/replay/conflict tests; live merge/search old code/canonical item; second scenario similar item remained separate; new history-preservation regression | PASS (fixed history) |
| 11 | Delayed old read cannot restore old assignee; old agent draft preserved but send disabled; backend rejects old agent | `SupportCasePage` revision guard + realtime/poll refresh; draft hooks; disable controls | Backend checks current assignee inside transaction for all agent actions | `cases.assignment_version/revision`, history | Browser delayed polling response test: after releasing old snapshot UI remained agent-b, draft preserved disabled, old-agent POST returned 404; frontend revision tests | PASS |
| 12 | Handover atomic; pre-commit failure changes nothing; lost response replay returns original; close-without-handover reason releases reservation; history persists restart | `ReservationPanel`, history UI, passenger confirmation | Single transaction in `reservations/service.py`; idempotency history; `PATCH /status`; startup recovery added for streams | Transaction boundary + history; DB restart test; seed/DB persistence | `test_reservations_postgres.py` A09/A10/A15 passed (PostgreSQL); live server crash/restart kept committed history; migration/seed verified | PASS |
| 13 | pytest tests for six core scenarios, both merge cases, both handover failures, model mocked | N/A | N/A | DB assertions via API tests | All listed tests executed on isolated PostgreSQL: `603 passed`; see §5 | PASS |
| 14 | Required stack and token estimator algorithm | React/TS/Vite/Tailwind/RTK Query | FastAPI/Pydantic/SQLAlchemy Async/PostgreSQL/Alembic | PostgreSQL 16.16; Alembic head `e61a7f2c9b30` | `tests/backend/ai/test_tokens.py`, frontend build/tsc, `alembic check` clean | PASS |
| 15 | Fresh DB setup, seed/reset/mock/login instructions, versions, actual test results, no secrets/venv/node_modules in delivery | README, env examples, UI | Config env docs; `.env.example` | Clean DB migration | `alembic upgrade head` on empty DB passed; `seed.py` passed; frontend build passed; team names/delivery ZIP excluded but not generated | PARTIAL |
| 16–19 | Optional OpenRouter/Liara/OpenAI-compatible backend env (base URL, model, key) without frontend exposure | Not exposed in frontend; `VITE_API_BASE_URL` only | `ai/config.py`, `ai/factory.py`, `ai/openai_provider.py`, `scripts/evaluate_avalai.py` | N/A | Offline config checks: mock mode disabled AvalAI; incomplete real config rejected without request; provider unit tests passed | NOT TESTED (live real key unavailable) |

## 3. Issues Found

| # | Severity | Issue | Root cause | Affected files |
|---|---|---|---|---|
| 1 | P1 | Crash/restart during AI stream left assistant message `streaming`; new sends returned `STREAM_ACTIVE` and retries `NOT_RETRYABLE`; support history stayed «در حال پاسخ» | No startup recovery for in-process streaming rows; `expire` only changed in-memory/display | `backend/app/modules/chat/attempts.py`, `backend/app/main.py` |
| 2 | P1 | Passenger did not see reservation or cancellation outcome in chat (PDF p. 7); only handover added a message | Reserve/cancel services created history/events but no public chat message; reason had to stay private | `backend/app/modules/reservations/service.py` |
| 3 | P1 | Editing active driver report did not affect matching; score stayed unchanged after editing report description | `PATCH /found-reports/{id}` updated only report row; match scoring read canonical `found_items` row | `backend/app/modules/found_items/service.py` |
| 4 | P1 | Cancelled-then-rebooked case detail returned old cancelled reservation instead of active one | `order_by(Reservation.status == "active")` ascending placed boolean false (cancelled) first | `backend/app/modules/cases/service.py` |
| 5 | P2 | Merged report history could be overwritten when editing canonical item | Item update copied fields onto all reports including merged historical rows | `backend/app/modules/found_items/service.py` |
| 6 | P2 | Two frontend `GeneratedText` tests failed; progressive words revealed at 100 ms instead of expected 30 ms | Timer interval drifted from test/expected burst behavior | `frontend/src/features/chat/GeneratedText.tsx` |
| 7 | P2 | Passenger chat draft lost on token expiry/reload/401; only support drafts were account-scoped | `ChatThread` used component `useState('')` instead of `useScopedDraft`; draft cleared before stream acceptance | `frontend/src/features/chat/ChatThread.tsx` |
| 8 | P3 | Report edit could leave cached `FoundItem` details stale in details modal | Report update invalidation omitted `{type:'FoundItem', id: itemId}` | `frontend/src/api/foundItemsApi.ts` |
| 9 | P3 | Default `pytest` only collected `tests/`; core backend tests lived in `backend/tests/` and were missed by README `pytest` command | `pyproject.toml testpaths=["tests"]` | `pyproject.toml`, `README.md` |
| 10 | P3 | `ruff format --check` reports 43 pre-existing unformatted files; ESLint has 2 pre-existing Fast Refresh warnings in `AppRoutes.tsx` | Existing repository formatting/pre-existing lint warnings | Not changed to avoid unrelated churn |

## 4. Fixes Implemented

- **Stream recovery**: added `recover_interrupted_streams(session_factory)` in
  `backend/app/modules/chat/attempts.py`, called at lifespan startup in `backend/app/main.py`.
  It marks orphaned assistant streaming rows `failed`; passengers can then retry them. Verified
  live by killing Uvicorn mid-stream and restarting: later history showed `failed` and the old
  flow no longer blocked new sends/retries.
- **Passenger reservation/cancellation feedback**: added generic public `system` messages
  (`RESERVED_MESSAGE`, `CANCELLED_MESSAGE`) in reserve, cancel, and close-without-handover
  cancellation, emitted as `message.created` realtime events. No agent reason is included.
  Added backend regression tests and updated `docs/API_CONTRACT.md`.
- **Report edit → item/match sync**: active report edits now update canonical `FoundItem`
  fields under row lock; report update invalidates the cached item in RTK Query. Added backend
  regression test proving match score/reasons update and item description changes.
- **Merged history preservation**: `PATCH /found-items/{id}` now synchronizes only active
  reports, leaving merged historical reports untouched. Added regression test.
- **Active reservation selection**: changed case detail ordering to active-first descending
  and added regression test for cancel-then-reserve.
- **Frontend `GeneratedText` timing**: interval changed to 30 ms, making both previously
  failing tests pass.
- **Passenger draft persistence**: `ChatThread` now uses account+case scoped `useScopedDraft`;
  AI-stream draft clears once `message_start` is accepted, not before, and support-chat draft
  clears on confirmed POST. Added frontend regression test covering failed stream preservation
  and restore/clear.
- **Test discovery**: `pyproject.toml` now collects both `tests` and `backend/tests`; README
  updated accordingly. New isolated test database `rahyab_test` was used for PostgreSQL runs.

## 5. Automated Test Results

Final executed run on 2027-01-02 (all results below are actual):

| Check | Command | Result |
|---|---|---|
| Full backend + Python tests (PostgreSQL concurrency enabled) | `TEST_DATABASE_URL=postgresql+asyncpg://rahyab:change-me-locally@localhost:5432/rahyab_test backend/.venv/bin/pytest backend/tests tests -q` | **603 passed** in 75.18 s |
| Default pytest (no `TEST_DATABASE_URL`, after testpaths update) | `backend/.venv/bin/pytest -q` | **580 passed, 23 skipped** in 45.36 s (skips are PostgreSQL-only concurrency tests) |
| Focused fixed-area backend run | `... pytest backend/tests/test_chat.py backend/tests/test_found_items.py backend/tests/test_reservations_postgres.py backend/tests/test_support_chat.py backend/tests/test_support_cases.py backend/tests/test_support_panel.py -q` | All included tests passed; new regressions included |
| Frontend tests | `cd frontend && npm test -- --reporter=dot` | **151 passed** in 17 files |
| Frontend production build | `cd frontend && npm run build` | Passed (Vite 818.61 kB JS chunk warning only) |
| TypeScript | `cd frontend && npx tsc -b --pretty false` | Passed |
| ESLint | `cd frontend && npm run lint` | 0 errors, 2 pre-existing Fast Refresh warnings in `AppRoutes.tsx` |
| Python lint | `cd backend && .venv/bin/ruff check app tests ../tests` | All checks passed |
| Diff whitespace | `git diff --check` | Passed |
| Migrations from empty DB | `DATABASE_URL=.../rahyab_migration_check alembic upgrade head` then `alembic check` | Head `e61a7f2c9b30`; “No new upgrade operations detected” |
| Seed | `DATABASE_URL=.../rahyab_e2e python seed.py` | Created 2 passengers, 2 agents, 3 vehicles, 4 trips, 5 cases, 1 report |

Baseline before fixes (for comparison): root `pytest` 377 passed; backend `backend/tests`
220 passed with `TEST_DATABASE_URL` (197 passed/23 skipped without); frontend 148 passed and
2 failed (`GeneratedText`).

Runtime versions verified: Python 3.12.10, Node v22.16.0, npm 10.9.2, PostgreSQL 16.16
(Docker `postgres:16-alpine`), Alembic head `e61a7f2c9b30`.

### Coverage of required scenarios

- Core six: authorization/isolation, idempotent message + new ID, concurrent claim, stream
  delay/cancellation during assignment, concurrent reservation, repeated cancellation replay.
- Both merge scenarios (success + conflicting active reservations) and both handover failure
  scenarios (pre-commit rollback + committed lost-response replay) passed on PostgreSQL.
- Added regressions: orphaned stream recovery, report edit→match refresh, merged history
  preservation, reservation/cancel/close passenger messages without reason leak, active
  reservation selection after cancel→rebook, passenger draft persistence.
- Existing suites additionally cover LLM case isolation/prompt privacy, token estimator,
  four simultaneous streams with support note, summary invalidation/late-generation protection,
  realtime event filtering/reconnect/dedup/out-of-order, SQL injection inputs, and pagination.

## 6. Frontend E2E Results

Executed with Playwright CLI (real Chrome) against an isolated database/server
(`rahyab_e2e`, Uvicorn :8001, Vite :5174, `LLM_MODE=mock`), with separate browser contexts per
user so sessions did not share cookies:

Main scenario (all passed):

1. Passenger A logged in at `/login`, saw own trips (`سفرهای من`), selected first trip (Dena
   Plaz), created case `RY-924633` (electronics / «کیس هندزفری مشکی»).
2. Initial AI mock streamed a Persian follow-up question (`نشونهٔ خاصی...`) over SSE and
   completed in 4.066 s; browser showed the reply.
3. Passenger sent follow-up «روی وسیله یک برچسب قرمز بود», then clicked «ارجاع به کارشناس
   پشتیبانی» while the second reply was streaming. Case moved to `در انتظار پشتیبانی`; the
   second stream was cancelled (`first_delta_ms=None`, no `message_end`); no completed assistant
   answer remained (`streamingStillVisible: 0`).
4. Agent A logged in separately, searched waiting queue by tracking code, opened the case and
   claimed it.
5. Agent A created driver report `F-299519` with vehicle, electronics, description, rear-seat
   location, timestamp and private marker «برچسب مخفی قرمز پشت کیس».
6. Agent A searched the report by code, opened details: private clue was shown only in the
   support detail modal; «پرونده‌های مشابه» included the passenger case and explained
   «دلیل تطابق».
7. Agent A reserved the item with reason; passenger A received
   «وسیلهٔ جامانده برای پروندهٔ شما رزرو شد.» in chat via realtime in **394 ms** without
   refresh.
8. Agent A typed draft «پیش‌نویس کارشناس اول», reassigned case to Agent B with reason «پایان
   شیفت». After reassignment Agent A's draft remained but textarea was disabled.
9. Agent B logged in, opened the same tracking code; saw active reservation
   «رزرو فعال», reason, history events «ثبت رزرو» and «تغییر کارشناس مسئول», and enabled reply
   box.
10. Agent B clicked «ثبت تحویل». Passenger A received delivery confirmation
    «وسیلهٔ جامانده برای شما تحویل شد.» and closed status via realtime in **292 ms**;
    passenger input became disabled; case showed `بسته‌شده`.
11. Passenger B logged in and opened Passenger A's case URL: page showed
    «پرونده مورد نظر یافت نشد», no A description leaked, API returned 404.

Second scenario (API/DB verification on same isolated stack, all assertions passed):

- Passenger B created a similar case «کیس هندزفری مشکی» on a different vehicle/trip (Dena
  Plaz vs Passenger A's other trip); driver report `F-616863` on that different vehicle remained
  a separate physical item (`F-100001` seed item remained separate).
- An unmatched driver report `F-834102` (orange scarf) had no positive matching score and
  remained available/free in `GET /found-items`.
- Case B claimed by Agent B, reservation created with secret reason, cancelled with secret
  reason, then re-reserved. DB history had `reservation_created` ×2 and
  `reservation_cancelled` ×1; `GET /cases/{id}` returned the active second reservation; passenger
  messages contained the three generic system outcomes and neither secret reason; Passenger A
  got 404 on Case B.

Delayed-response scenario (PDF p. 11, Playwright route interception): while Agent A had a case
open with draft «پیش‌نویس سارا», the next polling `GET /cases/{id}` response was captured and
held; an independent API reassignment to Agent B occurred, then the old response was released.
After release the case page still showed `agent-b`, draft remained preserved/disabled, and an
old-agent direct POST `/messages` returned 404 `CASE_NOT_FOUND`.

Console/network observations: no uncaught runtime/React errors; the only captured console
network errors were expected 404s for `SUMMARY_NOT_FOUND` polling and intentional forbidden
case access by Passenger B (plus initial unauthenticated `/auth/me` 401 on login screens).
Responsive/RTL code inspection: document is `lang="fa" dir="rtl"`; chat, tables and modals use
RTL-aware direction utilities (`dir="ltr"` only for codes/plates/time values). Automated frontend
tests cover mobile section ordering, keyboard/empty-submit behavior, loading/empty/error states,
and draft preservation.

## 7. LLM Verification

- **Mock mode (verified):** `LLM_MODE=mock` is the default and needs no network/key. Mock
  follow-up produced four chunks, 1 s apart (~4.06 s total), one request, estimated input/output
  tokens logged per stream (e.g. `input_tokens_est=295 output_tokens_est=13`). Two streams in
  one case did not duplicate passenger rows; interrupting by escalation cancelled the stream
  with no `message_end`.
- **Four concurrent streams (verified by automated test):** PostgreSQL
  `test_four_chats_while_agent_saves_note` passed; agent read and saved an internal note before
  streams finished; each stream had its own logs and case-scoped messages.
- **Provider configuration:** `scripts.evaluate_avalai --check-config` in mock mode reported
  “AvalAI is disabled, API key configured: no”; real mode without key reported “Configuration
  incomplete”; no network request was made. Offline provider tests cover malformed streams,
  timeouts, safe retry, cancellation, cleanup, status classification and no secret leakage.
- **Real provider live smoke:** **NOT TESTED** because no valid `LLM_API_KEY` was available in
  this environment. Real mode requires backend-only `LLM_MODE=real`, `LLM_BASE_URL`,
  `LLM_MODEL`, `LLM_API_KEY`; no model key is present in frontend files/build (only
  `VITE_API_BASE_URL` exists in `frontend/.env*`).
- **Summary behavior (verified live + automated):** live mock generated draft v1, manual edit v2,
  a new passenger correction made GET summary `is_stale=true` while retaining edited text,
  regeneration produced v3 with corrected color «سرمه‌ای». Automated tests verify the exact
  180-token estimator budget includes system prompt/message overhead/priming, retains early
  distinguishing detail and latest correction, excludes internal notes/driver data/private
  markers, and rejects late outputs that would overwrite edits.

## 8. Security and Data Integrity

- **Authorization and privacy:** passenger/other-passenger checks passed in backend and browser
  (404/403, no content leakage); old agent loses all write permissions after reassignment
  (backend 404, UI disabled); internal notes and private driver marker are excluded from
  passenger APIs, passenger realtime events, AI prompt projections, and list/detail schemas
  exposed to passengers; no search/API response leaked private marker to Passenger A/B in live
  probes.
- **Idempotency/concurrency:** PostgreSQL tests verified exactly one winner for concurrent case
  claim and concurrent item reservation, one active reservation per item/case, replay-safe
  reservation/cancellation/handover, stale cancellation cannot cancel newer reservation, stale
  item aliases resolve to canonical merged item, conflicting active reservations reject merge,
  and stale-agent actions fail.
- **Transactions/DB:** clean Alembic migration chain applies from empty DB with no drift;
  handover rollback leaves item/reservation/case unchanged; committed handover replay creates
  one confirmation/history; pre-commit failure produces no message/history; server process
  restart preserved committed DB state; stream crash recovery marked orphaned replies failed.
  Partial unique indexes and check constraints inspected in models/migrations.
- **Secrets:** no LLM key or password hash returned in API/browser responses; frontend env
  contains only API base URL; `.env` files untouched and not committed.

## 9. Remaining Issues

1. **Real model live smoke not run** — no API key; offline provider/config tests pass.
2. **Delivery documentation incomplete** — `README.md` still lacks actual team member names as
   required by PDF p. 15; `RESULTS.md` historical acceptance table row `A01–A14` still says
   `TODO / Not run` (this report records current executed audit evidence separately).
3. **Pre-existing formatting/lint debt** — `ruff format --check` reports 43 existing files
   needing format; ESLint 2 Fast Refresh warnings in `AppRoutes.tsx`. No functional/security
   impact; left untouched to avoid unrelated churn.
4. **Test database setup** — `TEST_DATABASE_URL` PostgreSQL-specific tests skip unless an
   isolated DB is supplied; report documents the required command. The local `rahyab_test`
   database was created for this audit; test schema cleanup is handled by fixtures.
5. **No admin UI** — backend supports admin role for read/assignment endpoints per contract, but
   PDF demo roles are passenger/agent only; no admin panel was required.

## 10. Final Readiness

**READY FOR TEAM TESTING.**

Core business behavior, privacy/authorization, concurrency, idempotency, transactional
handover, realtime updates, mock LLM streaming, summaries, report matching/merge, and the full
browser business scenario were verified against a real PostgreSQL-backed running stack and the
automated suite. Items remaining before formal delivery are documentation/delivery packaging
and optional real-provider live smoke, not blockers for team acceptance testing.

### Reproduce tests

```bash
# From repository root, using isolated test database (never the developer/prod DB)
docker compose up -d db
# create the test database once: docker exec rahyab-postgres createdb -U rahyab rahyab_test
export TEST_DATABASE_URL='postgresql+asyncpg://rahyab:change-me-locally@localhost:5432/rahyab_test'

# Full backend + Python test suite with PostgreSQL concurrency tests enabled
backend/.venv/bin/pytest -q
# Without TEST_DATABASE_URL (PostgreSQL-only tests skip): 580 passed, 23 skipped

# Frontend
cd frontend
npm test -- --reporter=dot
npm run build
npx tsc -b --pretty false
npm run lint
cd ..

# Backend lint and clean migration check
cd backend
.venv/bin/ruff check app tests ../tests
DATABASE_URL='postgresql+asyncpg://rahyab:change-me-locally@localhost:5432/rahyab_migration_check' .venv/bin/alembic upgrade head
DATABASE_URL='postgresql+asyncpg://rahyab:change-me-locally@localhost:5432/rahyab_migration_check' .venv/bin/alembic check
```

Additional verification commands used for the audit:

```bash
# Live isolated stack used for browser E2E
cd backend
DATABASE_URL='postgresql+asyncpg://rahyab:change-me-locally@localhost:5432/rahyab_e2e' .venv/bin/alembic upgrade head
DATABASE_URL='postgresql+asyncpg://rahyab:change-me-locally@localhost:5432/rahyab_e2e' .venv/bin/python seed.py
DATABASE_URL='postgresql+asyncpg://rahyab:change-me-locally@localhost:5432/rahyab_e2e' \
  CORS_ORIGINS='["http://localhost:5174"]' LLM_MODE=mock \
  .venv/bin/uvicorn app.main:app --port 8001

cd frontend
VITE_API_BASE_URL='http://localhost:8001/api/v1' npm run dev -- --port 5174
# Then drive Chromium with Playwright CLI (or Playwright tests) against http://localhost:5174
```

Offline LLM mode is the default; no real key is needed for any automated test above. For
optional real-provider smoke, set `LLM_MODE=real` plus `LLM_BASE_URL`, `LLM_MODEL`,
`LLM_API_KEY` only in the backend environment and do not commit them.
