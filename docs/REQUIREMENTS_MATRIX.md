# Requirements traceability matrix

Source of truth: Quera's `پروژه_اول_نسخه_کامل.md`, pages 1–19. This matrix records requested behavior and planned locations, not implementation status.

| Pages | Brief requirement | Planned modules/docs | Acceptance |
|---|---|---|---|
| 1–2 | End-to-end lost-item case; one physical item cannot be promised to two passengers; other case stays open | Cases, chat, found items, reservations | A05, A10 |
| 3 | Login/logout; password hashes; JWT authorization; ownership isolation; expired token asks login; drafts scoped per account; no public driver signup or in-app calls | Auth, trips, UI drafts | A01 |
| 3 | One-command seed: two passengers/two agents; shared-car trips at 19:24 and 19:51; one different-car trip per passenger; four chats and one separate case | Seed script, README | `TEST_PLAN.md` seed setup |
| 4 | Revisit cases by trip; see message-save state, case status and whether AI/agent is replying; first report is first chat message; tracking code | Cases and chat | A02 |
| 4 | SSE; stop/retry/escalate; safe Markdown; Enter sends, Shift+Enter newline, disable empty send | Chat API and UI | A04, A12 |
| 4 | Waiting/mine/closed queues; tracking-code search; item-type filter; separate reply/internal-note inputs; loading/empty/error UI | Cases and chat UI | A01, A12 |
| 4 | New messages and assignment changes visible in two browsers within two seconds without refresh; preserve agent draft | Revision-aware updates | A11, A12 |
| 5 | Only current agent replies; one claim winner; claim stops active AI stream, opening chat does not; rejected agent draft preserved | Cases/chat | A03, A04, A11 |
| 5 | Same message ID stores once and invokes AI once; a new ID is a new message; AI retry does not reinsert accepted user message | Chat idempotency | A02, A04 |
| 6 | Editable driver report with unique code and required vehicle, type, location, found time, private marker; code search and filters | Found reports | A07 |
| 6 | Explainable comparisons refreshed after edits; retain unmatched items; private marker only for support and excluded from AI | Matching and schemas | A14 |
| 7 | Reasoned reservation/cancellation; current-assignee authorization for reserve/cancel/handover/close; delivered item is terminal | Reservations | A05, A06, A10 |
| 7 | One concurrent reservation winner; both agent panels update; passenger sees own outcomes only; reassignment preserves reservation/history | Reservations and cases | A05, A06, A11 |
| 7 | Old cancellation retry cannot affect newer reservation; handover commits once; close without handover requires reason and releases item | Reservations | A06, A10 |
| 7 | Persist actor/time and reservation/cancellation reasons across restart | Case history | A06, A10 |
| 8 | Support-only summary with item facts, ambiguity, suggested question; prompt contains only that case's public chat | Summaries/AI | A13, A14 |
| 8 | Whole input including system prompt <=180 estimated tokens; retain early item detail and latest correction; stale label; edit/approve/reject; late output cannot overwrite edits | Summaries/token estimator | A13 |
| 9 | Four independent mock streams over four seconds while support reads and saves one note before they finish | AI mock/chat | A12 |
| 9 | Offline/no-key tests; interrupt model and backend streams separately; preserve report and mark incomplete answer; retry/escalate; log latency, request count and tokens | Tests/metrics/RESULTS | A02, A04, A12 |
| 10 | Explicit merge of confirmed duplicate reports; all codes resolve to same canonical item/status/history; similarity alone insufficient; unrelated vehicle report stays separate | Found reports | A07, A08 |
| 10 | Reject stale-page reservation after merge; reject merge with two conflicting active reservations | Found items/reservations | A05, A08 |
| 11 | Delayed old read cannot overwrite new assignee; old agent draft remains but send is disabled and backend rejects old agent | Case revision/auth/UI | A11 |
| 12 | Handover is atomic; pre-commit failure changes nothing; lost response after commit safely replays; document flow and alternative | Reservation service, README | A09, A10 |
| 13 | Pytest API+DB checks for six core cases, both merge outcomes, and both handover failures; model mocked | Tests | A01–A10 |
| 14 | Required stack; token estimate uses specified word/punctuation/message/request overhead | AI adapter | A13 |
| 15 | Fresh empty DB and no-key mode; versions/install/migrate/seed/run/login/mock/reset; team names; actual test results and four-chat metrics; exclude secrets/venv/node_modules | README, RESULTS, env examples | All |
| 16–19 | Optional OpenRouter or Liara through backend-only env base URL/model/key; separate real-provider smoke check; return to mock for delivery | AI provider/docs | Optional |

Update implementation status only when source, tests, and actual verification support it. Models or documentation alone do not mean a requirement is implemented.
