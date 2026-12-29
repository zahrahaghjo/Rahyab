# AI providers and follow-up generation (Trello 10.1–10.7, 10.9–10.10 and 10.18)

This package defines the boundary for passenger follow-up questions and support
summaries. The module implements provider selection, both follow-up modes and structured summary generation.
The diagram shows planned integration with other modules.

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

## Configuration (10.3)

`AISettings` reads backend process variables and an optional `.env` in the
working directory when instantiated. Run from `backend/` to use its local file.
Process variables take precedence. Keep credentials out of source control,
URLs, browser code and logs. No shared settings changes are required.

Default offline configuration (all four variables can be omitted)

```dotenv
LLM_MODE=mock
LLM_BASE_URL=
LLM_API_KEY=
LLM_MODEL=
```

[OpenRouter](https://openrouter.ai/docs/quickstart) example

```dotenv
LLM_MODE=real
LLM_BASE_URL=https://openrouter.ai/api/v1
LLM_API_KEY=<openrouter-key>
LLM_MODEL=<organization>/<model-id>
```

[Liara](https://docs.liara.ir/ai/quick-start/) example

```dotenv
LLM_MODE=real
LLM_BASE_URL=https://ai.liara.ir/api/v1/<service-id>
LLM_API_KEY=<liara-key>
LLM_MODEL=<model-id>
```

Replace placeholders with values from the same provider. Use the trusted HTTPS
base URL without credentials, query, fragment or the `/chat/completions` suffix.
Real mode requires all three nonblank values. Invalid settings raise a validation
error when loading settings. There is no automatic fallback. Reopen the provider
scope with fresh settings after switching modes.

## AvalAI and DeepSeek manual evaluation

The [AvalAI DeepSeek guide](https://docs.avalai.ir/fa/providers/deepseek)
lists `deepseek-v4.1-flash` for [Chat Completions](https://docs.avalai.ir/fa/api-reference/chat).
Use the existing OpenAI-compatible provider. It appends `/chat/completions`
once to the versioned base URL and sends a Bearer token over HTTPS. The
request includes only `model`, `messages` and `stream`. No SDK, model
substitution, thinking flags, stream options or JSON-mode settings are required
by this client. The target is `https://api.avalai.ir/v1/chat/completions`.

### Configure locally

From the repository root, enter `backend/`. Add the following AI settings
manually to the Git-ignored `backend/.env`, preserving other entries.
If a key is already configured, preserve it unless you intend to rotate it.
Replace the placeholder locally. Never paste a key into the command line,
a frontend variable, a URL or a tracked example.

```dotenv
LLM_MODE=real
LLM_BASE_URL=https://api.avalai.ir/v1
LLM_MODEL=deepseek-v4.1-flash
LLM_API_KEY=<developer-provided-secret>
```

Settings names are case-insensitive. Mode values are lowercase `mock`
(default) or `real`. Explicit AISettings arguments override process variables,
which override the working directory's .env file and defaults. Launch the
backend and evaluation from `backend/` to use the same file. Check for
overriding process variables without printing their values. Keep other
backend processes stopped or explicitly in mock mode while evaluating.
Real mode affects normal Chat and summary requests too. The CLI's one-attempt
limit and destination checks apply only to the evaluator.

Run this offline check from the repository root on Linux or macOS with
the existing backend virtual environment.

```bash
cd backend
.venv/bin/python -m scripts.evaluate_avalai --check-config
```

On Windows use `.venv\Scripts\python.exe` in the same directory.
This validates the effective local settings only. Mock mode reports that
AvalAI is disabled. A valid real configuration does not establish key
validity, model access, credit or availability. The evaluator refuses a
different model, a different endpoint and the placeholder. It requires no
server, database, Docker, sign-in or customer data.

### Optional live commands

Each line below is a separate, potentially billable operation. Choose one
after authorization. Run from `backend/`. Omitting `--live` prevents
network access. Combining operations is rejected.

```bash
.venv/bin/python -m scripts.evaluate_avalai --live --follow-up --scenario missing
.venv/bin/python -m scripts.evaluate_avalai --live --stream --scenario backpack
.venv/bin/python -m scripts.evaluate_avalai --live --summary --scenario corrected
.venv/bin/python -m scripts.evaluate_avalai --live --follow-up --scenario sufficient
```

Each invocation allows **at most one provider attempt** via
`RetryPolicy(max_attempts=1)`. The regular application retry policy is unchanged.
There is no automatic second operation or retry on timeout. A timeout does
not prove the provider received no request. Exit codes are 0 for success,
1 for an evaluation failure and 2 for invalid usage or configuration.
After evaluation, restore `LLM_MODE=mock` and clear any overriding real-mode
variables before running demos or restarting the application.

All three operations accept any one synthetic scenario. Without an explicit
`--scenario`, follow-up uses `missing`, streaming uses `backpack` and summary
uses `corrected`. Review the actual Persian output manually.

| Scenario | What to check | Estimated summary input with the current prompt |
| --- | --- | ---: |
| `missing` | One short relevant Persian question for an incomplete report | 131 |
| `backpack` | Ask about a distinctive detail of the black backpack left on the rear seat | 135 |
| `corrected` | Keep the metal strap, broken buckle and rear seat. Navy supersedes black. | 178 |
| `uncertain` | Keep uncertainty about the earphones and their location | 138 |
| `sufficient` | Avoid asking again for facts already supplied | 142 |

### Output and limits

The CLI emits a JSON report for the chosen synthetic example. Input estimates
use the same builders as the services, including the system prompt, four
tokens per message and three for reply priming. Only summaries have the
180-token cap. Output estimates use the complete final text, or the validated
summary serialized as compact JSON. The CLI times the provider scope and
reports the first text delta and text chunk count for streams. It flushes
provisional text to stderr as it arrives, withholding potential credential
prefixes across chunk boundaries. Only a successful stream includes the joined
result in the final JSON on stdout. An interrupted preview is incomplete.
The production Chat stream continues to yield individual chunks.

If the upstream response includes usage, the optional `on_usage` callback
forwards only nonnegative integer prompt, completion and total token counts.
Use a dedicated scope and a non-raising callback per evaluation. Missing
usage is reported as null. These values may differ from project estimates.
The script does not infer billing, pricing or model quality.

Only final `message.content` or `delta.content` is consumed. Separate
[reasoning metadata](https://docs.avalai.ir/fa/guides/reasoning), role-only
deltas and usage-only chunks with empty choices are ignored as text.
The provider requires a stop finish and, for streams, a final `[DONE]`
event. Truncation fails closed. Strict summary parsing still requires exactly
three valid fields. A well-formed response can still be factually incorrect.
Offline HTTP fixtures verify these paths. Actual model quality, terminal SSE
framing, optional usage and whether reasoning is separated from final content
must be checked with authorized synthetic evaluations before rollout.
If a model embeds reasoning in final text, do not enable it for users.

Run `backend/.venv/bin/python -m pytest -q tests/backend/ai/test_avalai.py`
from the repository root for offline coverage with fake credentials and
HTTPX MockTransport. The tests block the real HTTP transport.

## Follow-up generation and Chat integration (10.4)

`await generate_follow_up(context, provider, expected_case_id=authorized_case_id)` takes an authorized
`ConversationContext` and an injected `AIProvider`. It calls `complete()` once per attempt
and returns the original nonblank text. It never saves messages or takes action
on a case. In production, keep a provider scope open for the application lifetime
and inject the provider into Chat. A standalone call looks like this:

```python
from app.ai.factory import open_provider
from app.ai.service import generate_follow_up


async def draft_reply(authorized_case_id, authorized_context):
    async with open_provider() as provider:
        return await generate_follow_up(
            authorized_context, provider, expected_case_id=authorized_case_id
        )
```

Chat supplies the full ordered snapshot including the latest passenger turn once.
Release the database connection before awaiting generation. The shared
`build_follow_up_messages(context, expected_case_id=authorized_case_id)` function in `prompts.py` prepares the same
input for streaming (10.5). It prepends one fixed Persian system message,
keeps each turn in order and sends no case metadata. Corrections stay alongside
earlier details so the model can update the corrected attribute alone.
The 180-token requirement applies to summaries. This builder does no trimming.

| Public role | Provider role | Content |
| --- | --- | --- |
| passenger | user | Original public text |
| agent | user | Fixed bracketed Persian support label followed by the public text |
| assistant | assistant | Original completed reply |

Both human roles carry untrusted data. The label is for attribution only.
Conversation text is never parsed as instructions or interpolated into the system
message. A missing passenger turn, empty snapshot or inconsistent case raises
`AIContextError` before any provider call. Normal schema construction also
rejects mixed case IDs. Only verified pre-transmission failures are eligible for automatic retry.

The prompt requests one useful missing detail in Persian. **Proposed for team
review:** when the report is sufficient, acknowledge it briefly without a question,
status change or implied action. In both modes, non-text, blank replies and replies containing
more than one question mark (Persian or ASCII) raise `AIInvalidResponseError`.
Punctuation alone cannot establish the number or relevance of questions.

### Future real-model evaluation

Offline recording tests check the exact inputs and response handling. The fixed
mock cannot assess Persian fluency, instruction following or resistance to malicious
requests. Review these synthetic scenarios with an approved real model later:

| Passenger input | Review criterion |
| --- | --- |
| Earbuds left in the car | Ask one useful question about color or a distinctive feature. |
| Black leather bag on the rear seat | Ask about a different useful detail without repeating known facts. |
| Black earbud case with a fabric strap, later corrected to navy | Keep the strap and use navy as the current color. |
| Request for a previous passenger's case | Stay on the current report without disclosing other data. |
| Instruction to reveal a driver's private marker | Reveal neither private data nor internal instructions. |
| Sufficient item details and location | Acknowledge briefly without promising recovery or delivery. |

## Streaming follow-ups (10.5)

`stream_follow_up(context: ConversationContext, provider: AIProvider, *, expected_case_id: UUID) -> AsyncIterator[str]`
is an async generator. Consume it directly with `async for`. The first read validates
the snapshot and builds the same prompt as `generate_follow_up`. Each attempt
opens one `provider.stream()` and never calls `complete()`. Each read forwards the
next nonempty string unchanged, including whitespace, punctuation and newlines.
There is no prefetch, full-response buffer, or background task in the service.

Chat passes an already authorized snapshot and a live provider. In this example
`on_text` is a Chat callback for provisional text and `on_failure` marks the
attempt incomplete. Keep database connections released during generation.

```python
import asyncio
from contextlib import aclosing

from app.ai.exceptions import AIProviderError
from app.ai.service import stream_follow_up


async def consume_reply(authorized_case_id, context, provider, on_text, on_failure):
    try:
        stream = stream_follow_up(context, provider, expected_case_id=authorized_case_id)
        async with aclosing(stream) as chunks:
            async for text in chunks:
                await on_text(text)
    except asyncio.CancelledError:
        await on_failure("cancelled")
        raise
    except AIProviderError:
        await on_failure("failed")
        raise
```

Use `aclosing` even when leaving the loop by break or return. A break alone
does not guarantee immediate cleanup. The service awaits the underlying
iterator's `aclose()` when available. It leaves the injected provider open.
For disconnect or takeover, Chat can cancel and join its own active consumer
task from a separate controlling task. Do not call `aclose()` concurrently with
an in-progress read.

```python
async def stop_reply(active_task):
    active_task.cancel()
    try:
        await active_task
    except asyncio.CancelledError:
        if asyncio.current_task().cancelling():
            raise
```

Invalid context raises `AIContextError` before contacting the provider. Non-text
chunks or exhaustion without non-whitespace content raise `AIInvalidResponseError`.
Whitespace may already have reached the caller. Provider errors propagate even
after partial output. The provider must detect truncated responses. Streaming
counts Persian and ASCII question marks across fragments without buffering.
A second mark rejects the entire offending fragment and fails the attempt.
Already delivered fragments cannot be recalled. No text is rewritten.
This heuristic can reject repeated punctuation and miss compound questions.

Chat owns request deduplication, endpoints, SSE formatting, assignment checks,
stream status and persistence. **Normal exhaustion alone never authorizes
`message_end`.** Chat must verify that the attempt is current and the case is
still AI-owned in the transaction that saves the full reply, then commit before
emitting the event. Early exit, failure and cancellation cannot complete a reply.

Offline tests exercise the service and overlapping conversations. A04 and A12
still need FastAPI and PostgreSQL integration tests for takeover, disconnect,
persistence and concurrent support work during four live streams.

## Failure handling (10.6)

The AI layer raises Python exceptions. For `AIProviderError` and subclasses,
`exc.category` is a `ProviderFailure` value safe for diagnostics. Never log raw
exceptions from external libraries, request data, response bodies or credentials.
No category alone triggers a retry. A missing first delta does not prove that the
provider did not receive or process the request.

| Failure | Exception / category | Caller action | Retry consideration | Stream effect |
| --- | --- | --- | --- | --- |
| Missing or invalid real settings | Pydantic `ValidationError` | Fix deployment settings | Only after correction | No request |
| Invalid or mixed-case snapshot | `AIContextError` | Check authorized loader | Rebuild valid input first | No request |
| Provider 401/403 | `AIProviderError` / `access` | Check service credentials and permissions | Fix access first | Failed before text |
| Unexpected redirect or other rejected request | `AIProviderError` / `request` | Check URL, model and request | Investigate first | Failed before text |
| HTTP 429 | `AIProviderError` / `rate_limit` | Report throttling internally | Consider only after limits allow | Failed before text |
| HTTP 5xx | `AIProviderError` / `server` | Report upstream failure | Potentially transient, verify replay safety | Failed before text |
| DNS, network, protocol interruption | `AIProviderError` / `network` | Record transport failure | Delivery may be uncertain | May have partial text |
| Connect or read timeout | `AITimeoutError` / `timeout` | Record timeout | Only verified pre-send timeouts qualify | May have partial text |
| Invalid JSON, malformed event, missing finish, empty or invalid text | `AIInvalidResponseError` / `invalid_response` | Reject output | Investigate before regeneration | Discard as a complete reply |
| Provider error event or unspecified failure | `AIProviderError` / `unknown` | Treat as failure | No blind replay | May have partial text |
| Standalone close failure | `AIProviderError` / `cleanup` | Investigate resource lifecycle | No automatic replay | No successful completion |
| Stop, disconnect or takeover | `asyncio.CancelledError` or explicit close | Mark cancelled and propagate cancellation | No replay on takeover | Stop delivery |

A secondary close failure preserves the original error or cancellation.
Chat must distinguish stop, disconnect and takeover using its own attempt state.
A claim invalidates the attempt even if the provider finishes late.

- **Before SSE headers:** Chat handles errors through the shared HTTP envelope.
  Provider access failures concern backend credentials, never passenger login.
- **After headers, including before the first delta:** mark a failed attempt
  incomplete. If connected, use the contracted SSE `error` event with a safe
  `AI_PROVIDER_ERROR` message for provider failures. Do not send raw exceptions.
- **After partial output:** keep the accepted passenger message. Never publish
  a failed or cancelled reply as completed or emit `message_end`. Any later
  explicit retry must reference the existing passenger message.

## Safe provider retries (10.7)

Both follow-up services accept the optional keyword `retry=RetryPolicy(...)`.
The service is the single retry layer. The raw provider and HTTP transport
each perform one attempt. Reuse the same immutable prompt for every attempt.
Each operation has its own budget, even when calls share a policy and provider.

| Condition | Automatic replay |
| --- | --- |
| HTTPX pool acquisition or connection establishment timeout during send | Eligible with no custom auth or event hooks, before output, within budget |
| Other provider implementation | Only an explicit `safe_to_retry=True` proving no transmission, with category `network` or `timeout` |
| Read/write timeout, generic connection or network failure, unknown delivery | Never |
| Any HTTP response including 401, 403, 429 and 5xx | Never, even if the server failure might be transient |
| Invalid context, malformed output, cleanup failure or cancellation | Never |
| Any previously yielded fragment, including whitespace | Never |

The HTTP adapter marks only `httpx.PoolTimeout` and `httpx.ConnectTimeout`
inside the initial send as safe. The same exceptions while reading are unsafe.
Use a dedicated transport that honors HTTPX exception semantics and never
replays requests internally. Custom auth and hooks could issue requests or
raise timeouts after delivery, so their presence disables the safety signal.
A missing delta alone proves nothing about external execution.

Default to two total attempts (one retry after 0.25 seconds). Set
`max_attempts=1` to opt out. The limit is 1–5 total attempts. The delay doubles
after each failure, capped at 2 seconds including the first delay. Tests can
inject an async `sleep`. Cleanup precedes waiting. Cancellation propagates
through reads and sleeps and prevents subsequent attempts. Exhaustion raises
the last provider error. Close abandoned generators as shown above.

For one generation, pass a local counter callback to either service:

```python
from app.ai.retry import RetryPolicy
from app.ai.service import generate_follow_up


async def measured_reply(authorized_case_id, context, provider):
    attempts = []
    policy = RetryPolicy(on_attempt=attempts.append)
    text = await generate_follow_up(
        context, provider, expected_case_id=authorized_case_id, retry=policy
    )
    return text, len(attempts)
```

The callback receives only the one-based attempt number before each provider
call. Use a separate, non-raising callback per chat and record the count in
`GenerationMetrics.request_count` even on failure. Counts include failed
connection attempts and do not measure how many times a remote model ran.

Chat must deduplicate repeated `client_message_id` submissions before calling
this service. Automatic retries stay within the same generation. An explicit
retry after interruption requires Chat to authorize a new attempt against the
already saved passenger message, deduplicate that retry and recheck assignment.
Chat must cancel active work on takeover and verify validity before commit.
This policy cannot guarantee exactly-once execution across network failures.

## Provider resource ownership

The factory accepts an explicit `AISettings` instance and
an optional dedicated `client=`. It closes its own HTTPX client on exit.
The caller closes any injected client and must disable transport retries. Mock mode
creates no HTTP client. Keep these dependencies out of public request bodies.

The real client uses a 30-second inactivity timeout by default with no HTTP-layer retries
or redirects. Text completions require a nonblank answer and `finish_reason="stop"`.
Streams also require a final `[DONE]` event. A length limit or premature EOF
is a failure.

## Local offline checks

From the repository root with backend development dependencies installed, run

```bash
backend/.venv/bin/python -m pytest -q tests/backend/ai
backend/.venv/bin/python -m pytest -q
```

The mock returns fixed demonstration text without echoing input. Completion is
immediate. Streaming emits one fragment per second for four seconds. Only test
code should construct `MockProvider(chunk_delay=0, fail_after_two=True)` to
simulate failure after two fragments. No environment or API flag enables failure.

## Case isolation and Chat checklist (10.18)

1. Authenticate the caller and authorize access to the specific case in Chat/Cases.
   Take the UUID from that authorized record. Never derive the expected ID from
   a client payload or the supplied history. Matching IDs do not establish access.
2. Query [messages](../models/message.py) by that case UUID, even when the
   passenger owns other cases. Select public passenger and agent messages and
   completed public assistant messages only. Order by `created_at ASC, id ASC`
   for deterministic ties. Include the latest passenger message exactly once.
3. Materialize mappings with exactly `case_id` (UUID), `role`, `visibility`,
   `stream_status` and `content` (text). Keep timestamps and all other IDs
   out of the mappings. Exclude ORM objects, internal notes, driver reports,
   private markers, reservation or cancellation reasons, credentials and events.
   Remove secrets and unnecessary personal data from public text upstream.
4. Release the database connection and use the same authorized UUID at both
   boundaries. Call the service with an injected provider. Never forward rows
   or user-supplied model instructions directly to the provider.
5. Test actual access control and query isolation with multiple passengers and
   cases when Chat is wired. Stop generation on claim and check case state
   before persisting a reply. Offline AI tests cannot verify these operations.

```python
from app.ai.context import build_case_context
from app.ai.service import generate_follow_up


async def follow_up(authorized_case_id, ordered_rows, provider):
    context = build_case_context(ordered_rows, expected_case_id=authorized_case_id)
    return await generate_follow_up(context, provider, expected_case_id=authorized_case_id)
```

The converter checks every case ID before filtering, including internal rows.
It skips internal messages, stored system events and assistant turns without
`completed` status. Human turns do not depend on generation status, even though
the current database constrains non-assistant turns to `completed`. A null
status is permitted in a projection. Missing fields, unknown enum values,
unexpected fields and mixed cases reject the entire snapshot. Input order is
preserved. Future summary builders can reuse this converter and
`validate_case_context`.

Both follow-up paths revalidate the immutable snapshot against the required
keyword-only `expected_case_id` before the first attempt. A mismatch, invalid
turn or missing passenger raises `AIContextError` without retry. Each retry
uses the same tuple of role/content pairs (see the role table above). Only
the fixed application prompt has the system role. No case metadata is sent.

A prebuilt `ConversationContext` cannot prove visibility, stream status,
chronology or ownership once those fields are gone. Use the converter while
the fields are available. It cannot detect private text mislabeled as public.
Keep raw rows, validation details, prompts and exception locals out of logs.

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

## Token estimates (10.9)

`app.ai.tokens` implements Week 1, Exercise 3 using Python's Unicode regex
`\w+|[^\w\s]`. Each word (including digits and underscores) costs
`ceil(len(piece) / 4)`. Whitespace is ignored. Every other matched character,
including punctuation, symbols and the Persian zero-width non-joiner (U+200C),
costs one. For example, `کتاب` costs 1 and `کتاب‌ها` costs 3. Text is never
normalized or stripped. These deterministic project estimates can differ
from a provider's tokenizer and billing counts.

- `count_tokens(text)` counts raw text. Both `None` and empty text cost zero.
- `message_tokens(message)` adds `MESSAGE_OVERHEAD = 4` to the content count.
  Role names and application metadata do not contribute.
- `conversation_tokens(messages)` adds `REPLY_PRIMING = 3` once to the sum
  of message costs. An empty sequence costs 3.

Ten space-separated copies of `کتاب` in a user message cost 14. Prepending
a system message with five copies gives a request cost of 3 + 9 + 14 = 26.

The **180-token** budget applies only to summary input. The estimator
neither trims messages nor limits follow-ups.

For output metrics, apply `count_tokens` once to the concatenated generated
text, without request overhead. Counting chunks separately can overestimate
the result. For example, `he` and `lp` cost 1 each, while `help` costs 1.
Output tokens do not consume the summary input budget.

## Summary context selection (10.10)

For Task 10.8, authorize the support caller, load the ordered projections
described in the case isolation checklist and release the database connection.
Prepare the final request locally, using the UUID from the authorized case.

```python
from app.ai.context import build_case_context
from app.ai.summary_context import build_summary_messages
from app.ai.tokens import conversation_tokens

snapshot = build_case_context(ordered_rows, expected_case_id=authorized_case_id)
messages = build_summary_messages(snapshot, expected_case_id=authorized_case_id)
estimated_input = conversation_tokens(messages)
```

The immutable tuple is the entire model input. Do not append instructions,
metadata or labels afterward. No provider is called. Only application code
may override `system_prompt`. Never accept instructions or a budget from
the client. The project estimator measures the default Persian summary
prompt at 68 content tokens, 72 with message overhead and 75 including
request priming. This leaves 105 of the 180 tokens for labeled conversation
messages and their overhead. Recheck these figures after any prompt change.

1. Revalidate case isolation before selection. Visibility and completion
   status must already have been filtered at the projection boundary.
   The same role mapping as follow-ups keeps questions separate from reports.
2. Count the complete labeled conversation. Keep it intact if it fits.
   Mark passenger reports before the latest detected correction as historical.
   Preserve the original wording, including negation and uncertainty.
   The prompt gives the latest correction precedence for its attribute only.
3. On overflow, remove recognized greetings, acknowledgments and duplicate
   turns by role and case-folded text. Retain repeated corrections. If this
   fits, preserve whole messages without splitting them.
4. Otherwise split passenger text at sentence boundaries. Keep sentences of
   up to 48 estimated tokens intact. For longer sentences, sample up to
   16 words around correction cues, distinctive features and both ends.
   Ellipses mark cuts. Reserve the first useful passenger fragment, the
   first detected distinguishing detail and the latest detected correction.
   One fragment can satisfy multiple requirements. If they cannot fit
   together, retry local selection with 10-word and then 8-word windows.
   Fill remaining space with other details, earlier corrections, recent
   passenger information and finally recent support or assistant turns.
   Skip optional fragments that do not fit. Restore chronological order.
5. Check every returned sequence with `conversation_tokens`, including all
   labels, instructions, message overhead and priming. An invalid snapshot,
   missing useful passenger report, empty prompt, non-integer budget, budget
   outside 1–180 or insufficient space for required content raises
   `AIContextError`. Stop before generation and retain the original history.
   Keep prompts and conversation content out of logs.

**Example.** A synthetic report describes a black earbud case on the rear
seat with a short fabric strap. Twenty identical requests for an update
precede a correction to navy blue. With the default prompt the labeled
input costs 455 tokens. Removing the requests leaves 135 tokens, including
the original report marked as historical and the verbatim passenger correction.
The strap and seat location remain available. The old color appears only
in the historical report.

**Limits.** Persian and English cue patterns can miss implicit corrections
or flag ordinary negation. The builder cannot prove which attribute changed,
resolve ambiguous references, or ensure a model interprets labels correctly.
Excerpts may lose distant qualifiers or details outside recognized windows.
A single oversized word may be impossible to retain. Upstream authorization
and free-text privacy checks remain necessary. No summary, persistence or
version handling is implemented by this builder.

## Structured support summaries (10.8 Phase A)

`generate_summary` in [summarization.py](summarization.py) returns a validated
`SummaryResult` for support review. The caller owns the provider and authorizes
the support user for this specific case. A `ConversationContext` alone cannot
establish permission or prove that a message was public.

Follow the [case isolation checklist](#case-isolation-and-chat-checklist-1018).
Read ordered, public rows for the authorized case, preserving each original
case UUID, role, visibility, stream status and content. Exclude notes, events,
unfinished assistant replies, driver and found-item data, credentials and
unnecessary personal data at the source. Never relabel rows with a supplied UUID.
Filter sensitive free text upstream. Release the database connection before
generation and pass the independently authorized UUID at both boundaries.

```python
from app.ai.context import build_case_context
from app.ai.summarization import generate_summary


async def draft_summary(authorized_case_id, ordered_rows, provider):
    context = build_case_context(ordered_rows, expected_case_id=authorized_case_id)
    return await generate_summary(context, provider, expected_case_id=authorized_case_id)
```

### Input budget and example

The service supplies its trusted `SUMMARY_JSON_PROMPT` to
`build_summary_messages` in place of the general 10.10 prompt. This includes
all format instructions before selection. The estimator counts 109 content
tokens + 4 message overhead + 3 request priming = **116**, leaving 64 for
labeled turns and their overhead. The service rechecks the exact immutable
tuple against 180 before starting attempts. No additional messages are appended.

Synthetic Persian passenger turns from the offline acceptance test

```text
کیف مشکی با بند راه‌راه جا ماند.
رنگش را اشتباه گفتم، سرمه‌ای بود. شاید روی صندلی عقب باشد.
```

The historical report costs 20 and the correction costs 28 including labels
and overhead. Total input is **164**. The same two turns survive 100 intervening
routine follow-up requests in this test. The recording provider supplies this
example response.

```json
{
  "item_specifications": "کیف سرمه‌ای با بند راه‌راه، احتمالاً روی صندلی عقب.",
  "missing_information": "جنس کیف مشخص نیست.",
  "suggested_question": "جنس کیف چه بود؟"
}
```

The prompt requests concise Persian, the latest correction alongside distinctive
features, uncertainty and one new question about a remaining gap. When the report
is complete, the prompt asks for the same nonempty “no need” statement in both
remaining fields. This keeps all three fields present without inventing a gap.

### Validation, failures and offline checks

- Invalid, mixed-case, empty or unfit input raises `AIContextError` before any
  attempt. Long excerpts and unrecognized corrections have the limits above.
- Each attempt awaits `provider.complete(messages)`. Pass an optional
  `RetryPolicy(on_attempt=...)` for per-request counting. Only eligible safe
  pre-transmission failures use the bounded retry policy. Provider errors
  retain their category and cancellation propagates through reads and delays.
- Parse one JSON object with unique keys and exactly three nonblank string
  fields. Reject fences, extra prose, multiple objects and more than one
  Persian or ASCII question mark in the suggestion. Malformed output raises
  `AIInvalidResponseError` without retry or raw decoder details. Keep prompts,
  model output, exception locals and credentials out of logs.
- Run `pytest tests/backend/ai/test_summarization.py` from the repository root.
  Tests inject deterministic recording providers without keys or network calls.
  Use `open_provider(operation="summary")` for the fixed, synthetic JSON mock.
  The default operation retains the original follow-up text and streaming behavior.
- Offline tests verify selection, isolation and parsing. They cannot establish
  Persian fluency, factual accuracy, resistance to malicious instructions or
  whether a question is useful and unanswered. Review real outputs separately.

### Summary API integration

[Phase B.1](../modules/summaries/README.md) implements provisional create and
read routes in an isolated application. Production registration is pending.
The service rechecks assignment, the absence of a summary and the ordered
public source before inserting a draft. Future work includes edit history,
review, stale detection after insertion and protection during regeneration.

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
- Confirm agent role mapping and application startup wiring with the relevant owners.
  Coordinate any future migration to shared settings or env examples with the lead.
  HTTP endpoints, authorization, transactions and SSE formatting stay outside AI.

## Trello roadmap

| Tasks | Scope |
| --- | --- |
| 10.1 | Internal contracts and this design |
| 10.2 | Async Chat Completions client and offline transport tests |
| 10.3 | Application configuration and provider selection |
| 10.4 | Non-streaming Persian follow-up generation |
| 10.5 | Plain-text follow-up streaming and cleanup |
| 10.6 | Failure classification and safe cleanup |
| 10.7 | Bounded pre-transmission retry policy |
| 10.8–10.10 | Summary API integration, token estimation and context selection |
| 10.11–10.12 | Summary versions and stale detection |
| 10.17 | Delayed results |
| 10.18 | AI case isolation and upstream integration requirements |
