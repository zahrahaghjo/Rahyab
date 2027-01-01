# Test results

This file is the delivery report required by the project brief. Fill it only with tests that were actually run. Do not mark planned or unexecuted scenarios as passed.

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

| Chat | First-delta latency | Total response time | Model requests | Input token estimate | Output token estimate |
|---|---:|---:|---:|---:|---:|
| Chat 1 | TODO | TODO | TODO | TODO | TODO |
| Chat 2 | TODO | TODO | TODO | TODO | TODO |
| Chat 3 | TODO | TODO | TODO | TODO | TODO |
| Chat 4 | TODO | TODO | TODO | TODO | TODO |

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
