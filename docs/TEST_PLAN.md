# Acceptance test plan

The test suite should use PostgreSQL and a deterministic local AI mock; tests must not require internet access or a real model key. These are planned scenarios, not claims that tests currently exist or pass. The seed command must create two passengers, two agents, shared-car trips at 19:24 and 19:51, another-vehicle trip per passenger, four independent chats, and an extra case.

| ID | Scenario | Expected result |
|---|---|---|
| A01 | Passenger A requests passenger B's case, trip, messages, or internal notes | No private data is returned and no state changes. |
| A02 | Send one passenger message twice with the same ID, then with a new ID | First ID is stored and sent to AI once; new ID creates a second message. |
| A03 | Two agents claim the same waiting case concurrently | Exactly one assignment succeeds; the other receives conflict; only current agent may reply. |
| A04 | Escalate after first AI SSE delta and claim before generation ends | Stream is stopped/superseded; no partial assistant reply is marked complete; passenger report remains. |
| A05 | Two agents reserve one physical item for separate cases concurrently | One reservation succeeds; one conflict; database has one active reservation. |
| A06 | Cancel reservation A, reserve for case B, replay cancellation A | Reservation B remains active; cancellation A has one history event. |
| A07 | Merge two reports with no conflicting active reservation | Both tracking codes resolve to one canonical item, with history preserved. |
| A08 | Merge two reports with conflicting active reservations | Merge is rejected and neither reservation nor report identity changes. |
| A09 | Fail handover before transaction commit | Item and reservation remain active/reserved; case open; no handover history or confirmation. |
| A10 | Commit handover but drop HTTP response, then retry same key | Case closed; item delivered; one history event and one public confirmation. |
| A11 | Delay an old case read, reassign, then deliver the old response | Client keeps the new agent/revision; old agent cannot write even with a valid token. |
| A12 | Four simultaneous mock streams while agent writes an internal note | Streams remain isolated; note is saved once before streams finish. |
| A13 | Add a passenger correction during summary generation | Old result is marked stale/rejected; current summary reflects original distinguishing detail and latest correction; agent edits survive late response. |
| A14 | Search item with no candidate case and inspect passenger/AI payloads | Item remains available; private driver marker is absent from passenger data and AI input. |
| A15 | Close an assigned case without handover while it has an active reservation | The case closes with a reason, the reservation is cancelled, the item is released, and both history entries identify the acting agent and timestamp. |

## Required scenario details

- **Core six (brief page 13):** A01 access; A02 duplicate message ID/new ID; A03 competing agent claims and replies; A04 escalation/claim during stream; A05 competing reservations; A06 replay old cancellation after a newer reservation.
- **Merge cases:** A07 merges two confirmed reports with at most one active reservation; A08 rejects merging two independently reserved items and leaves both unchanged. Verify every historical code resolves to the canonical item's status/history, while a visually similar report from another vehicle stays independent.
- **Handover failures:** A09 injects an exception before transaction commit and reads back via a new DB connection; A10 commits all writes but drops the response and retries the same request. Verify one history entry and one passenger confirmation.
- **Reservation lifecycle:** Race two cases for one physical item and verify exactly one active reservation; replay cancellation A after reserving the item for case B and verify B remains active; replay handover with the same key and verify one delivery message and one history entry. A15 verifies closing without handover releases an active reservation.
- **Manual stale-response scenario:** Delay a case read by three seconds, reassign during the delay, then deliver the old response. Both list and detail retain the new agent; old agent draft remains but sending is denied by UI and API; new agent can reply.
- **Four-chat scenario:** Start four independent streams with one chunk per second and completion around four seconds. After first delta, write an internal note to another case before streams end. Note appears once, messages stay case-scoped, and model/backend can each be interrupted independently.
- **Summary token scenario:** Construct more than 180 estimated tokens, request a summary, then send a color correction during generation. The next prompt stays at most 180 per the estimator in `ARCHITECTURE.md`, preserves the early strap detail and latest color, and cannot overwrite agent edits with late output.

## Reporting

For each executed scenario, record command/setup, expected result, actual result, and database assertions in root `RESULTS.md`. For concurrent cases, ensure requests overlap rather than running sequentially. For AI streams, record first-delta latency, total time, request count, and estimated input/output tokens per chat. An optional real-provider smoke check does not replace offline tests; never record an unrun scenario as passed.
