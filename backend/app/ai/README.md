# AI service contracts (Trello 10.1)

This package defines the boundary for passenger follow-up questions and support
summaries. Only the Pydantic schemas, provider protocol and exception hierarchy
are implemented. The diagram and workflows below describe planned integration.

```mermaid
flowchart LR
    Cases[Cases] -->|Claim invalidates generation| Chat[Chat]
    Chat -->|Authorized public turns| AI[AI service]
    Summaries[Summaries] -->|Authorized public turns| AI
    AI -->|Text deltas| Chat
    AI -->|SummaryResult| Summaries
    AI -->|ModelMessage sequence| Provider[AIProvider]
    Provider --> Real[OpenAI-compatible client]
    Provider --> Offline[Deterministic offline provider]
```

## Input boundary

- The authorized data loader checks caller access and selects only public turns
  from the requested case in conversation order. Include passenger and agent
  turns by role and visibility. Require `stream_status == "completed"` for
  assistant turns only. The current [Message model](../models/message.py)
  constrains non-assistant rows to `completed`, but human turns do not depend
  on a generation lifecycle.
- Project rows into `PublicMessage`. Never include internal notes, driver reports,
  private markers, credentials, other cases or unnecessary personal data.
  Minimize sensitive free text before building model input.
  `ConversationContext` checks matching case UUIDs. It cannot verify visibility
  or authorization once the loader has removed those fields.
- Send only `ModelMessage.role` and `content`. Map passenger to `user` and
  assistant to `assistant`. Preserve agent attribution as conversation data
  using a team-agreed label. Exclude stored system messages. Only trusted
  application instructions may use the provider's `system` role.
- Keep prompts, payloads, exception chains and raw validation errors out of logs.
  Pydantic hides inputs in formatted errors, but structured errors can retain them.

## Provider and stream lifecycle

`AIProvider.stream(messages)` returns an async iterator consumed directly with
`async for`. Await `complete(messages)` for a full response. Providers release
resources on exit, propagate cancellation and raise a typed provider error on
failure, timeout or truncation. Partial text cannot signal successful completion.

Chat owns message persistence, stream lifecycle and [SSE events](../../../docs/API_CONTRACT.md#sse-contract).
Commit the passenger message before generation. Release database connections
while awaiting the model. Chat emits `message_start` and `text_delta`, then
rechecks the active attempt and case ownership atomically with the final write.
Emit `message_end` only after commit. On failure mark the response incomplete
and emit `error` if connected. Stop or disconnect cancels generation. Cases
coordinates cancellation with Chat on claim. Opening a case has no such effect.

- Duplicate submission with the same case, client message ID and payload reuses
  the saved message and attempt. Reject conflicting payloads.
- A provider retry repeats an external call. Count each call and avoid automatic
  replay after partial output or uncertain delivery.
- An explicit user retry starts a new attempt for the saved passenger message.
  Chat must deduplicate repeated submissions of that retry.

## Support summaries

The planned summary service restricts access to authorized support staff.
`SummaryResult` contains item specifications, missing or ambiguous information
and one suggested question. Keep chat history available on provider failure.

Budget the entire request, including the system prompt, at **180 estimated tokens**
maximum. Sum ceil(word length / 4) per word, one per punctuation symbol, four
per message and three per request. Preserve an early distinguishing detail
and the latest correction, then check the final input before sending.

Capture the public chat revision and summary version before generation. Recheck
both in a short write transaction. Discard delayed results after edits or review.
New public turns make prior summaries stale. Discard in-flight results based
on older turns. Preserve versions for edits, approval and rejection.

## Offline verification plan

Use real FastAPI and test PostgreSQL with only the external provider replaced.
Run four independent streams without internet or keys, one chunk per second for
about four seconds. Read another case and save a note before streams finish.
Test failure after chunk two, client disconnect and claim separately. Verify
stored state and provider inputs. Record per-chat first-delta latency, duration,
request count, estimated input/output tokens and status with `GenerationMetrics`.

## Open decisions

- Lead and Chat owner must agree on durable attempt identity, retry keys and
  duplicate stream behavior. A generation-attempt table is one option.
- Confirm summary API and persistence ownership, review permissions, version
  constraints and the public chat revision mechanism with the team.
- Confirm agent role mapping and provider configuration with the relevant owners.
  HTTP endpoints, authorization, transactions and SSE formatting stay outside AI.

## Trello roadmap

| Tasks | Scope |
| --- | --- |
| 10.1 | Internal contracts and this design |
| 10.2–10.3 | Async client, offline provider and configuration |
| 10.4–10.7 | Follow-up questions, streaming, errors and retry coordination |
| 10.8–10.10 | Summary API integration, token estimation and context selection |
| 10.11–10.12 | Summary versions and stale detection |
| 10.17–10.18 | Delayed results and end-to-end case isolation |
