# State machines

These are recommended domain transitions. Existing model constraints currently use the values called out below; reconcile the API vocabulary before implementing routes.

## Case

```text
ai_handling → waiting_agent → in_progress → closed
                       ↘ in_progress (claim)
in_progress → waiting_agent (explicit release/reassignment policy only)
```

- A claim is allowed only from an unassigned claimable case and has one concurrent winner.
- Reassignment changes the current agent but preserves the case and appends history.
- Close with handover follows a delivered reservation; close without handover requires a reason and releases an active reservation.

## Physical found item

```text
free → reserved → delivered
 ↑        |
 └────────┘ cancellation with reason
```

`delivered` is terminal. Report merge changes report-to-canonical-item resolution; it does not create a second independently reservable copy.

## Reservation

```text
active → cancelled
active → delivered
```

Cancelled and delivered are terminal. Cancellation targets a reservation ID, not the item's currently active reservation.

## Assistant response

```text
streaming → completed
streaming → cancelled
streaming → failed
```

Only a completed response is a completed assistant reply. Claiming the case cancels or supersedes its active stream; partial text may be retained as an explicitly incomplete attempt, never as a complete answer.

## Summary

```text
draft → stale (source chat changed)
draft → approved | rejected
stale → draft (regenerated/reviewed version)
```

Agent edits and review decisions must be protected from late generation responses. Keep prior versions or sufficient audit metadata to explain which messages were summarized.
