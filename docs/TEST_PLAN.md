# Acceptance test plan

The test suite should use PostgreSQL and a deterministic local AI mock; tests must not require internet access or a real model key. These are planned scenarios, not claims that tests currently exist or pass.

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

## Reporting

For each executed scenario, record command/setup, actual result, and database assertions in root `RESULTS.md`. For concurrent cases, ensure requests overlap rather than running sequentially. For AI streams, record first-delta latency, total time, request count, and estimated input/output tokens per chat.
