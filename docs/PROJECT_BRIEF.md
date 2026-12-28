# RahYab project brief

## Goal

Build a lost-and-found support application in which a passenger reports an item against a trip, an assistant gathers details, and a support agent compares the case with driver-reported found items. An agent may reserve a physical item for one case and record the handover. The central correctness requirement is that one physical item cannot be promised to two passengers.

## Roles

- **Passenger:** views own trips and cases, reports a missing item, chats about the case, and sees only their own public case outcomes.
- **Support agent:** claims and manages cases, records internal notes and driver reports, reviews matches, and performs reservation and handover actions for currently assigned cases.
- **Admin:** administrative access as defined by the backend authorization policy.
- A driver account and in-app driver workflow are not required by the brief; agents record driver information after contact.

## Required workflows

1. Authenticate users and enforce role and ownership checks on every backend request.
2. Create and revisit cases from a passenger's trips; use the initial report as the first chat message.
3. Stream assistant responses, allow stopping/retrying, and allow escalation to a support agent.
4. Let agents claim/reassign cases, reply, add private notes, and search/filter queues.
5. Record driver reports with unique tracking codes and a private marker; compare reports with eligible passenger cases without leaking the marker.
6. Reserve, cancel, merge duplicate reports, hand over, or close a case with safe concurrent and retry behavior.
7. Summarize public case chat for support agents, mark stale summaries, and preserve agent edits.
8. Provide deterministic mock AI behavior for offline development and acceptance testing.

## Acceptance focus

- Passenger isolation and internal-note privacy.
- Idempotent messages and state-changing requests.
- Exactly one winner for concurrent case claims and item reservations.
- A stale cancellation cannot affect a newer reservation.
- Handover changes are atomic and replay-safe.
- AI failure or interruption does not lose the passenger report or save partial output as complete.
- Multiple independent chats and support work can proceed concurrently.

## Out of scope unless agreed

- Public passenger registration, driver login, in-app phone calls, payment, and production deployment infrastructure.

Detailed scenarios are listed in `TEST_PLAN.md`.
