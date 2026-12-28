# Implementation backlog

Priorities: **P0** contract prerequisite, **P1** required product behavior, **P2** delivery polish. Task numbers are stable references for PRs; assign named owners in team planning.

| ID | Priority | Task | Subtasks / acceptance |
|---|---|---|---|
| T01 | P0 | Reconcile API and data contract | Agree roles and enums; login transport; case/found-item fields; idempotency; revision fields; align `API_CONTRACT.md` and `ERD.md`. |
| T02 | P0 | Complete domain schema | Add case tracking/revision as agreed; canonical physical-item merge reference; AI generation attempt/idempotency persistence; add forward Alembic migration. |
| T03 | P1 | Authentication and trips | Password hashing; login/logout/current-user; JWT expiry/revocation; role and ownership dependencies; passenger trip list/detail; tests based on project brief pages 3 and 13. |
| T04 | P1 | Seed data | Repeatable command for two passengers, two agents, shared-car trips at 19:24 and 19:51, another-vehicle trip per passenger, four independent chats, and an extra case; document test credentials. |
| T05 | P1 | Case lifecycle | Create case with initial message and tracking code; passenger/support queues (waiting, mine, closed); item-type filter and tracking lookup; atomic claim; reassignment; close with reason; history. |
| T06 | P1 | Chat and notes | Authorized history; public passenger/agent replies; private notes; client message ID dedupe; preserve drafts after rejected sends. |
| T07 | P1 | AI streaming | OpenAI-compatible async provider; backend-only OpenRouter/Liara-style environment config; offline four-second mock with one chunk per second and cancellation after chunk two; SSE deltas/end/error; stop/retry; escalation cancels active assistant output. |
| T08 | P1 | Found reports and matching | Create/edit/search by tracking code; filter by vehicle/type/status; include found time and private marker; explain candidates with trip context; retain unmatched items; never send private marker to passenger/model. |
| T09 | P1 | Report merge | Explicit authorized merge; preserve old tracking codes/history; resolve canonical item; reject conflicting active reservations and stale-ID booking. |
| T10 | P1 | Reservation workflow | Atomic reserve with reason; specific-ID cancellation with reason; current-agent checks; idempotent handover; close-without-handover release. |
| T11 | P1 | Summary | Public-chat-only input; exact brief token estimator and 180-token whole-request cap; preserve early distinguishing detail and latest correction; stale marking; suggested question; review/edit/approve/reject; protect edits from late output. |
| T12 | P1 | Frontend workflows | Login/logout, trips, passenger chat, agent queues, item/report screens, reservation actions; safe Markdown and keyboard behavior; loading/empty/error; account-scoped drafts; revision-aware updates under two seconds. |
| T13 | P2 | Verification and handoff | Pytest API+DB for six core scenarios, both merge cases and both handover failures; manual delayed-response browser scenario; four-stream metrics; actual RESULTS.md; fresh-clone versions, seed/reset/accounts, architecture and alternative design. |

## Dependency order

`T01 → T02 → T03/T04 → T05 → T06 → T07`; `T05 + T08 → T09/T10`; `T06 + T07 → T11`; frontend integration proceeds against the agreed contract; `T13` closes the delivery.

## Definition of done

- The behavior and authorization match the contract and business rules.
- Relevant migration and docs are included when needed.
- Retry, failure, and concurrency behavior has an acceptance scenario.
- UI data states and draft behavior are handled.
- PR reports verification actually performed; no test result is assumed.
