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

## Reservation concurrency and recovery

- Ran `python -B -m pytest -p no:cacheprovider --tb=short -q -ra backend/tests tests/backend` with mock AI and an isolated PostgreSQL 14.2 TEST_DATABASE_URL. The suite includes SQLite fixtures. All 581 tests passed in 108.22 seconds.
- Before the fix both delayed operations returned 200 after cancellation and replacement. Both now return 409 RESERVATION_NOT_ACTIVE and leave the replacement active.
- A09 and A10 in `backend/tests/test_reservations_postgres.py` discard pooled connections before verifying rollback or committed state and replay. An additional isolated run restarted the temporary PostgreSQL instance before those checks. All four new cases passed. The committed tests never restart a shared database.

### Report merge and reservation lock ordering

- PostgreSQL 14.2 detected deadlocks before the fix in all three forced races between report merge and cancellation, handover or case closure.
- After aligning the lock order, all three tests passed. Each verified a 409 conflict, preserved active reservation on the canonical item, and successful retry with the same key.
- Full backend rerun with the same isolated setup above: 584 passed, 0 skipped in 107.96 seconds. Ruff passed on both changed Python files.
