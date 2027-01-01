# Test results

## AI follow-up and summary verification, 2027-01-01

- Offline regression run on Windows with Python 3.13.5, PostgreSQL 19.0,
  private test schemas and `LLM_MODE=mock`. From the repository root,
  `python -m pytest -q tests backend/tests -p no:cacheprovider --tb=short`
  passed 592 tests in 60.22 s. Ruff passed on the AI and chat changes.
  The separate four-chat benchmark below includes server-side timings.
- Live AvalAI diagnostics with synthetic reports reproduced non-JSON output
  and a JSON object followed by extra commentary. Summary requests now specify
  JSON output and disable thinking for the configured AvalAI DeepSeek v4 family.
  Invalid data still fails validation. The original failed response was not retained.
- Live API test with a leather bag report and a black color plus fabric strap
  follow-up produced 7 and 12 text deltas, respectively. Both streams ended
  with `message_end` and all four messages persisted as completed. The assistant
  asked about size and then the closure. Agent handoff and summary creation
  succeeded. Passenger summary access returned 403.
- Page 8 live check using the synthetic earbud case and a long conversation.
  The first draft returned 201. The passenger corrected black to navy and
  the previous draft became stale. Regeneration returned 201 with navy and
  the short fabric strap. Rebuilding the model input from that history
  gave 179 estimated tokens including the system message. Live output varies
  and still requires agent review.

## Support summaries, 2027-01-01 (A13, A14)

Windows, Python 3.13.5, Node 22.18.0, PostgreSQL 19.0 on loopback port
55433, Alembic head `f3b8c1d6e2a4`. Windows excluded 5341–5440.
The development database already had the seed accounts and migration head.
Tests used a separate database named `rahyab_summary_test` and private schemas.

| Check | Observed result |
| --- | --- |
| `python -m pytest backend/tests tests -q --tb=short --basetemp=.venv/pytest-summary-02` | 585 passed in 53.22 s, including initial message, SSE, provider transport, PostgreSQL races and summary review |
| Frontend Vitest | 137 passed across 15 files in 7.94 s |
| Ruff and ESLint on changed source and tests | Passed |
| `npm run build` | Passed, Vite warned about an 811.10 kB JS chunk |
| Edge, separate agent and passenger sessions | Login, assigned case, summary POST 201, passenger follow-up 200, agent saw new message and قدیمی, no summary panel for passenger |

The initial sandbox run hit Windows temporary-directory permissions (441
passed, 142 setup errors). The final run used a fresh project-local base
directory. The build needed permission for esbuild to spawn.

Before the fix, passenger follow-ups after claim went to the AI stream and
returned 409 AI_UNAVAILABLE. The support conversation now uses a public
message POST without an AI attempt. PostgreSQL tests exercise ownership,
idempotency, conflict handling, stale detection, concurrent isolated cases,
private notes and driver data, timeout/retry and correction during generation.
The existing version and source checks discard late output.

The page 8 regression captures the final provider messages and independently
counts each request. Rebuilding the synthetic RY-902649 snapshots gave
189 and 209 chat tokens before and after correction (including overhead),
then 167 and 179 total input tokens respectively after selection with the
system prompt. The corrected input retained the short fabric strap and navy.
Edge showed navy first and black only in explicitly historical text. The
additional passenger message left the draft stale for manual regeneration.

Local mode was mock. No LLM_BASE_URL, LLM_API_KEY or LLM_MODEL was configured.
HTTP transport tests cover provider errors offline. Live model output quality
and latency remain unverified.

This file is the delivery report required by the project brief. Fill it only with tests that were actually run. Do not mark planned or unexecuted scenarios as passed.

## Passenger chat regression run, 2027-01-01

Windows, Python 3.13.5, Node 22.22.2, PostgreSQL 19.0, mock model.
Compose pulled PostgreSQL 16 but Windows denied port 5432. Tests and browser
checks used a separate local PostgreSQL cluster on 55433. The integration
fixtures used private schemas. The browser used Alembic head and seed data
on this isolated cluster with Vite on 15173 and Uvicorn on 18000.

### Diagnosis

Before changes, Edge showed one saved passenger message after HTTP 201 and
no chat POST. Reusing the creation key on the normal stream returned HTTP
409 MESSAGE_ALREADY_SAVED. A manual turn completed in mock mode. Separately,
an HTTPX synthetic upstream stream with text, stop, usage without choices
and [DONE] raised AIInvalidResponseError. The same response without the
usage frame succeeded. ChatResponse converted exceptions to failed rows,
which ChatThread displayed as incomplete. No live model configuration was
available to identify the original deployment's specific failure.

### Checks

- Repository root with LLM_MODE=mock and TEST_DATABASE_URL pointing at the
  isolated cluster, `python -m pytest -q tests backend/tests --tb=short`
  passed 581 tests in 48.90 seconds. The run included Postgres chat, takeover,
  retry, privacy, isolation, rollback and summary tests. Earlier sandbox runs
  could not create pytest temporary fixtures. The full run used normal temp access.
- In frontend, `npm test` passed 136 tests across 15 files. `npm run build`
  passed with a bundle size warning. `npm run lint` found zero errors and two
  Fast Refresh warnings in the unchanged AppRoutes.tsx.
- `ruff check backend/app/modules/chat backend/app/ai/mock_provider.py backend/app/ai/openai_provider.py backend/tests/test_chat_postgres.py tests/backend/ai/test_openai_provider.py` passed.
- Headless Edge via Playwright against the running app exercised passenger login,
  trip selection and case creation. The thread showed one «کیف چرمی», then
  «وسیلهٔ شما چه رنگی بود؟» in four parts. After «مشکی بود» the assistant
  asked about distinguishing marks. Reload preserved all four messages and
  the stream POST count remained two. An unauthenticated 401 appeared before
  login. Authenticated chat requests returned HTTP 200 text/event-stream.
- A test-only mock interrupted after part two. Edge showed retry. PostgreSQL
  retained one question, one empty failed attempt and one completed retry.
  Stop in a separate case left an empty cancelled attempt after reload.
- Four concurrent authenticated HTTP streams each emitted message_start,
  four text_delta events at approximately 1.02, 2.03–2.04, 3.04 and 4.05–4.06
  seconds, and message_end at 4.06 seconds. No external model calls were made.

## Environment and commands

- Python version: 3.12.0
- Node.js version: Not used for this backend security/load task
- Database/version: PostgreSQL 16.16 in local Docker; tests used the separate `rahyab_test` database
- Test commands: See “Security and local load checks” below; the full offline backend run is recorded separately
- Mock mode configuration: `LLM_MODE=mock`; load checks did not exercise AI/SSE endpoints
- Seed/reset commands: `alembic upgrade head`, then `python seed.py` against `rahyab_test`

## Acceptance scenarios

| Scenario | Command/setup | Expected result | Actual result | Status |
|---|---|---|---|---|
| A01–A14 (`docs/TEST_PLAN.md`) | TODO | See test plan | Not run | Not run |

## Four-chat concurrency metrics

2027-01-01, offline mock, PostgreSQL 19, four independent passenger reports.
From the repository root, set `TEST_DATABASE_URL` to an isolated PostgreSQL database
and run `python -m pytest -q backend/tests/test_chat_postgres.py -k four_chats -p no:cacheprovider --tb=short --log-cli-level=INFO`.
Each row below is one reply in log order. Times are measured by the backend from
stream start. Estimates include the system message, role labels, message overhead
and request priming. Output is counted after joining the four text deltas.

All four streams ended with `message_end`. After the first delta in each stream,
the agent read a fifth case, saved a note and read it back exactly once at 1,105 ms.
All four streams were still running. Each case had only its own report and answer.


| Chat | First-delta latency | Total response time | Model requests | Input token estimate | Output token estimate |
|---|---:|---:|---:|---:|---:|
| Chat 1 | 1010 ms | 4059 ms | 1 | 294 | 8 |
| Chat 2 | 1006 ms | 4041 ms | 1 | 294 | 8 |
| Chat 3 | 1003 ms | 4038 ms | 1 | 294 | 8 |
| Chat 4 | 1003 ms | 4039 ms | 1 | 294 | 8 |

## Concurrency, reliability, and recovery follow-up (2026-12-31)

The existing backend already implements transactional state changes, current-agent
authorization, revisions, idempotency, and history persistence. This follow-up
adds PostgreSQL regression coverage for failure and recovery boundaries; no API
request/response contract was changed.

| Scenario | Command/setup | Expected result | Actual result | Status |
|---|---|---|---|---|
| A09: pre-commit handover failure | `test_reservations_postgres.py` on isolated PostgreSQL; injected failure while recording outbox events, after handover writes were staged | Transaction rolls back; reservation/item stay active/reserved, case stays open, and no confirmation/history is left | Verified using a fresh session after the injected failure | Passed |
| A10: committed handover, response lost, pool reconnect and retry | Same test module; invoke and commit service operation, dispose DB pool, retry HTTP request with original idempotency key | Retry returns committed result; no duplicate handover history or passenger confirmation | One delivery history row and one confirmation remained after reconnect/replay | Passed |
| PostgreSQL reservation regression suite | `pytest -q backend/tests/test_reservations_postgres.py -ra` after the reservation refactor, with `TEST_DATABASE_URL` pointing only to `rahyab_test` | Existing reservation/claim/idempotency cases plus the two recovery regressions pass | 18 passed in 14.82s | Passed |
| Full backend suite with PostgreSQL | `pytest -q backend/tests -ra` after the reservation refactor, with `TEST_DATABASE_URL` pointing only to `rahyab_test` | All backend tests, including PostgreSQL concurrency cases, pass | 211 passed in 237.98s; no skips | Passed |
| Ruff and whitespace | `ruff check backend/tests/test_reservations_postgres.py`; `git diff --check` | No lint or patch-format errors | Ruff passed; diff check passed (Git emitted only its LF/CRLF advisory) | Passed |

After the reservation transaction refactor, the local SQLite-backed backend suite
passed 194 tests with 17 PostgreSQL-only skips in 253.59s. The PostgreSQL suite
was then rerun against `rahyab_test`: the reservation module passed 18 tests and
the full backend suite passed 211 tests with no skips. Ruff passed for the
reservation service and tests.

## Security and local load checks (2026-12-31)

These checks ran against the local development API and a separate, seeded
PostgreSQL database. The API was bound to `127.0.0.1` and stopped after load
testing. Load requests were read-only GETs alternating between case and found-item
lists; this is a local smoke/load check, not a production capacity benchmark.

| Check | Setup/command | Actual result | Status |
|---|---|---|---|
| Offline backend suite | `pytest -q backend/tests -ra`, without `TEST_DATABASE_URL` | 193 passed, 16 skipped because PostgreSQL was not configured | Passed with skips |
| PostgreSQL integration suite | `test_chat_postgres.py`, `test_reservations_postgres.py`, `test_summaries_postgres.py`, `test_summary_review.py` against `rahyab_test` | 59 passed, 0 skipped | Passed |
| SQL-injection regressions | `pytest -q backend/tests/test_sql_injection_inputs.py -ra` | 2 passed; login and case/item/report search inputs treated SQL-like text as data; seeded row counts unchanged | Passed |
| Load baseline | Local API, PostgreSQL 16.16, 50 requests / 5 workers | 50 HTTP 200, 0 failures; 142.38 req/s; median 26.5 ms; p95 97.1 ms; max 101.4 ms | Passed |
| Elevated local load | Local API, PostgreSQL 16.16, 500 requests / 20 workers | 500 HTTP 200, 0 failures; 174.22 req/s; median 95.2 ms; p95 207.5 ms; max 351.3 ms | Passed |
| Ruff | `ruff check backend/tests/test_sql_injection_inputs.py backend/scripts/load_smoke.py` | All checks passed | Passed |

The initial PostgreSQL test attempt used a not-yet-created test database and
failed during setup; no test data was written to the regular `rahyab` database.
After creating and migrating `rahyab_test`, the PostgreSQL suite above passed.
The first load attempt exposed proxy handling for loopback requests; the harness
was changed to ignore ambient proxy settings and both recorded load profiles then
completed successfully.

## Notes

- Record failures and deviations from expected behavior.
- Keep real API keys, `.env` values, `venv`, and `node_modules` out of this report and delivery ZIP.
