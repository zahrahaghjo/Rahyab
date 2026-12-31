# Concurrency and idempotency

## General policy

- Check current authorization and state inside the transaction that performs a mutation.
- Use database constraints as the final protection against concurrent writes; translate expected constraint conflicts into documented `409` errors.
- A retry with the same key and same payload returns the original result. Reusing a key with a different operation or payload is rejected.
- Keep idempotency records for at least the lifetime of the corresponding business record/history.
- Do not keep a database transaction open during provider network calls or SSE streaming.

## Case claim and assignment

Claim with a conditional update or row lock that requires the case to be claimable and unassigned. Exactly one agent wins. Write assignment history and increment `assignment_version` in the same transaction. Every protected reply or reservation rechecks current assignment server-side.

## Message creation and AI generation

Uniqueness scope for passenger message IDs is `(case_id, client_message_id)`. Persist the accepted passenger message before starting generation. A repeated ID reuses that message and its generation attempt; a new ID is a new message. Track generation separately so a stream disconnect does not create duplicate messages or mark partial output completed.

When assignment changes to a support agent, invalidate or cancel the active assistant generation. Before persisting a completion, verify the generation is still current and the case remains AI-owned.

## Reservation and report merge

- Lock the canonical physical item and relevant case in a consistent order before creating a reservation.
- Preserve a unique database constraint allowing at most one active reservation per physical item and, if retained as a business rule, per case.
- Change the physical item's status and reservation status in the same transaction. Only the currently assigned agent may reserve, cancel, hand over, or close the case.
- Scope reserve, cancel, handover, and close idempotency keys to the case and operation. A replay must validate the original actor and request data before returning the existing record.
- A report/item alias resolves to the canonical item before checking/reserving; persist the canonical ID and return it. A reservation request racing a merge must either serialize against its locks or fail with a retryable conflict, never reserve an alias independently.
- Merge locks both canonical items in stable ID order, checks active reservations, and commits aliases/history atomically. Reject if both sides have conflicting active reservations.
- Cancellation, handover and closure lock the case, then the physical item, then the reservation. Merge also locks items before reservations. Refresh the locked rows and verify the reservation still references the locked item. If merge moved it, return `409 RESERVATION_STATE_CONFLICT` without applying the stale action. A retry resolves the current item.
- A report merge is an explicit agent action with a required reason. Candidate detection is advisory only. The merge stores the source report's target, actor, reason, and timestamp; it never removes tracking codes.
- A stale frontend page cannot bypass canonical resolution or uniqueness constraints.

## Cancellation

Cancellation targets one reservation ID and is idempotent for that reservation. It must not search for and cancel whichever reservation is active now. Therefore a retry of cancellation A cannot cancel a later reservation B for the same item.

## Handover

Within one transaction: verify current case agent and active reservation; update reservation and item to delivered; close the case; insert history; insert one public confirmation message; persist the idempotency result. Any error rolls the whole transaction back. A retry returns the original success and creates no extra events.

Closing without handover requires a reason. In the same transaction, cancel any active reservation, release its item, close the case, and record both lifecycle events with the acting agent and timestamp.

## Stale reads and events

Increment a case `revision` for relevant state changes and return it in case responses/events. The client applies a response only if its revision is not older than the current one. Keep `assignment_version` for assignment-specific conflict detection if useful; it does not replace a general case revision.

The brief requires new messages and assignment changes to appear in two browsers within two seconds without manual reload. Verify the chosen update transport against that target and preserve local support drafts during updates and reassignment.
