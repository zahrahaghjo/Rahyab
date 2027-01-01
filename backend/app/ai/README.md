# Passenger AI and support summaries

Install from the repository root with Python 3.12+ in a virtual environment.

```sh
python -m pip install -r backend/requirements-dev.txt
LLM_MODE=mock python -m pytest -q backend/tests tests/backend
```

Use a clean test environment with no real credentials. Leave `TEST_DATABASE_URL`
unset unless it points to an isolated disposable PostgreSQL test database.
See the [application setup](../../../README.md) for database and server startup.

## Configuration

`AISettings` reads process variables first and optionally the working directory's
`.env`. Run the server from `backend/` to use its local configuration. The
default `LLM_MODE=mock` needs no network or key. Follow-ups use simple Persian
keyword rules, four chunks one second apart and optional test interruption
after two. Summary mocks use Persian heuristics on passenger excerpts to apply explicit color corrections and suggest a question about missing details. Neither simulates
model reasoning. Keep delivery and automated tests in mock mode.

AvalAI example for separately authorized evaluation only

```dotenv
LLM_MODE=real
LLM_BASE_URL=https://api.avalai.ir/v1
LLM_MODEL=deepseek-v4.1-flash
LLM_API_KEY=<backend-only-token>
```

Use a trusted HTTPS API root without credentials, query, fragment or completion
suffix. Real mode requires valid configuration and fails closed. Never put
credentials in the browser, logs or version control. The adapter sends one
POST per attempt to `{LLM_BASE_URL}/chat/completions`, with redirects disabled.
Summary calls use JSON object mode and strict local validation of all three fields.
For AvalAI DeepSeek v4 summaries, thinking is disabled to keep commentary out of
the JSON. Passenger streaming uses the normal text protocol. Invalid summaries
fail without storing a draft or automatically issuing a second request.

From `backend/`, `python -m scripts.evaluate_avalai --check-config` validates
local settings offline. The synthetic evaluator requires explicit `--live`
and one of `--follow-up`, `--stream` or `--summary` for a potentially billable
single attempt. It checks the AvalAI host and model. Never run live in CI.

## Integration

Authorize first. Query completed public passenger, agent and assistant messages
for one case in ascending (created_at, id) order. Pass exactly case_id, role,
visibility, stream_status and content. Exclude case descriptions, private
markers, notes, system events and unfinished replies. Never accept client
history. Use the authorized ID independently at both boundaries.

```python
from contextlib import aclosing
from app.ai.context import build_case_context
from app.ai.factory import open_provider
from app.ai.retry import RetryPolicy
from app.ai.service import stream_follow_up

context = build_case_context(rows, expected_case_id=case_id)
# End the database transaction before opening the provider.
async with open_provider() as provider:
    policy = RetryPolicy(on_attempt=record_attempt, can_retry=is_current)
    async with aclosing(stream_follow_up(
        context, provider, expected_case_id=case_id, retry=policy
    )) as chunks:
        async for text in chunks:
            yield text
```

`generate_follow_up` has the same arguments and returns a string.
`generate_summary` in `summarization.py` uses `open_provider(operation="summary")`
and returns a validated three-field SummaryResult. See the
[summary lifecycle and UI handoff](../modules/summaries/README.md).
Injected HTTP clients remain caller-owned. Factory clients use a 30-second
HTTPX timeout per operation, separate from Chat's total stream deadline.

Only content deltas reach Chat. A successful stream requires nonblank output,
a stop finish and [DONE]. On cancellation close the iterator and propagate
cancellation. On AIContextError reject the snapshot. On AIProviderError
(including AITimeoutError and AIInvalidResponseError) keep the passenger
message and mark the reply incomplete. Never log upstream bodies. The default
allows two attempts only for confirmed safe failures before transmission,
such as pool/connect timeouts without custom auth or hooks. Never retry after
a delta, uncertain transmission, HTTP failure or malformed output.

## Context and metrics

Follow-ups use the complete authorized snapshot. Summaries cap the final
payload at 180 estimated tokens including JSON instructions and role labels.
Count each word as ceil(length / 4), each punctuation mark as one, four per
message and three per request. Selection tries full turns, removes noise,
then prioritizes the first report, an early identifying detail and the latest
correction in chronological excerpts. Heuristics can miss unusual wording.
If required excerpts cannot fit, generation fails before a provider attempt.

Measure first delta, total time and attempts per reply. Use
`conversation_tokens(build_follow_up_messages(context, expected_case_id=case_id))`
and `count_tokens("".join(parts))`. The evaluator reports independent provider
usage when available. Estimates are not billing measurements.

## Chat owner patch proposal

- In `modules/chat/attempts.py::_prepare`, retain the five fields above through
  the question ID cutoff. Replace the tuple list in Run.history with a validated
  ConversationContext or pass the projections to the adapter. Current SQL filters
  correctly but drops provenance before AI validation.
- In `modules/chat/provider.py::generate`, remove reconstructed PublicMessage
  objects. Use the validated context and independent case ID as above. Pass
  `can_retry=lambda: current(run)` from `response.py::chunks` through generate
  to RetryPolicy. Check current before initial dispatch too. The async guard
  runs after backoff and before counting a retry. Keep polling and the final
  locked assignment check since a handoff can still race dispatch.
- Verify takeover during backoff when updating tuple-based test fixtures.

Chat logs use the model-facing message tuple for input estimates and the joined
text deltas for output. The request counter includes safe transport retries.

Cases saves the initial report without a ChatAttempt. The creation flow starts
generation using the saved message UUID as `initial_message_id` on the chat stream.
