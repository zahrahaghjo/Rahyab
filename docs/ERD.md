# Entity relationship model

This document reflects the starter SQLAlchemy models and highlights domain gaps. It does not imply the related business APIs exist. Confirm any schema changes with the team and add forward Alembic migrations.

```mermaid
erDiagram
    USER ||--o{ TRIP : passenger
    VEHICLE ||--o{ TRIP : used_by
    USER ||--o{ CASE : owns
    TRIP ||--o{ CASE : concerns
    USER o|--o{ CASE : assigned_agent
    CASE ||--o{ MESSAGE : contains
    MESSAGE ||--o| CHAT_ATTEMPT : reply
    MESSAGE ||--o| CHAT_ATTEMPT : source
    MESSAGE ||--o{ CHAT_ATTEMPT : question
    USER o|--o{ MESSAGE : sends
    CASE ||--o{ CASE_HISTORY : records
    RESERVATION o|--o{ CASE_HISTORY : referenced_by
    CASE ||--o{ CASE_SUMMARY : summarizes
    VEHICLE o|--o{ FOUND_ITEM : found_on
    VEHICLE o|--o{ FOUND_REPORT : reported_on
    FOUND_ITEM ||--o{ FOUND_REPORT : has_reports
    FOUND_ITEM ||--o{ RESERVATION : reserved_as
    FOUND_REPORT o|--o{ RESERVATION : source_report
    CASE ||--o{ RESERVATION : matched_case
    USER ||--o{ RESERVATION : agent
    FOUND_REPORT o|--o{ FOUND_REPORT : merged_into
```

## Current tables

- `users`: username, password hash, role, created time. Current roles are constrained to `passenger`, `agent`, `admin`.
- `vehicles`: model and unique plate number.
- `trips`: passenger, vehicle, optional driver name, start/end time.
- `cases`: passenger, trip, optional assigned agent, unique tracking code, item type, description, status, assignment version, revision, timestamps.
- `messages`: case, optional sender, role, visibility, content, optional client message ID, stream status, timestamp. Partial unique index on `(case_id, client_message_id)` when present.
- `found_items`: required vehicle, item type, description, location, private marker, status, found time, optional canonical-item reference for merged aliases.
- `found_reports`: unique tracking code, physical item, required vehicle, copied report details, status, optional self-reference to merged report, merge actor/reason/time.
- `reservations`: physical item, optional report, agent, case, status, reason, cancellation reason, lifecycle timestamps. Partial unique indexes permit one active reservation per item and per case.
- `case_history`: case, optional reservation, actor, previous/new agent, event, optional idempotency key, reason, timestamp. Partial unique key per case when supplied.
- `case_summaries`: case, creator/reviewer, content, suggested question, source message count, version, status, review and timestamps.

## Relationship and integrity rules

- A case belongs to one passenger and one trip. Enforce that the trip belongs to the case passenger in service logic or with an appropriate schema design; separate foreign keys alone do not guarantee it.
- A reservation points to one physical item and one case. The current schema's uniqueness indexes enforce at most one active reservation per item and per case.
- Reports have unique tracking codes and point to a physical item. The current self-reference tracks a merged report but does not by itself canonicalize all aliases or prevent merge cycles.
- Merge operation locks report/item rows in stable order, preserves every tracking code, re-points reports from the source item to the canonical item, transfers a single active reservation, and rejects conflicting active reservations.
- Internal messages are represented by `visibility='internal'` and must be authored by an agent according to current check constraints.
- Deletion is restricted for historical business records in the current foreign keys; preserve auditability.

## Schema notes and remaining work

- Migration `e61a7f2c9b30` requires a vehicle for physical found items and driver reports. It refuses to run if existing rows have `vehicle_id IS NULL`; assign each such record to a verified vehicle before upgrading. It does not invent vehicle identities or rewrite historical data.

- Migration `9c2f7a41d6b8` adds the unique `cases.tracking_code` and non-negative general `cases.revision`. Existing `assignment_version` still covers assignment changes. Case `description` remains for creation/read responses, while the initial public passenger message is the conversation record.
- Define canonical physical-item resolution for merged reports, with cycle prevention and alias lookup.
- Chat branch revision `348cbd27df02` adds `chat_attempts`. Its primary key references the assistant reply. The unique source references the passenger question for initial generation, or the interrupted assistant reply for a retry. Each attempt retains the original question and assignment version. The reply row owns stream status. Review this forward migration with the lead before shared deployment.
- Define retention/uniqueness for idempotency keys on reservation, cancellation, handover, and merge operations.
- Decide whether a case may retain historical reservations after cancellation; the current schema allows this and restricts only active rows.

Review `API_CONTRACT.md` before changing field names or enum values.
