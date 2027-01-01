import asyncio
import logging
import re
from contextlib import aclosing, suppress
from time import monotonic

import anyio
from fastapi.responses import StreamingResponse

from . import provider
from .attempts import MAX_SECONDS, Run, current, finish
from .streaming import message_event, stream_error, text_delta

logger = logging.getLogger(__name__)


def estimate(text):
    return sum((len(t) + 3) // 4 for t in re.findall(r"\w+|[^\w\s]", text))


async def chunks(run, on_attempt):
    # Check assignment during slow provider reads as well as between deltas.
    async with aclosing(
        provider.generate(run.reply.case_id, run.history, on_attempt=on_attempt)
    ) as source:
        while True:
            pending = asyncio.create_task(anext(source))
            try:
                while not (await asyncio.wait([pending], timeout=0.5))[0]:
                    if not await current(run):
                        return
                try:
                    value = pending.result()
                except StopAsyncIteration:
                    return
                if not await current(run):
                    return
                yield value
            finally:
                if not pending.done():
                    pending.cancel()
                    with suppress(asyncio.CancelledError):
                        await pending


class ChatResponse(StreamingResponse):
    media_type = "text/event-stream"

    def __init__(self, run: Run):
        self.run = run
        self.settled = run.history is None
        super().__init__(
            self.events(), headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"}
        )

    async def __call__(self, scope, receive, send):
        try:
            await super().__call__(scope, receive, send)
        finally:
            with anyio.CancelScope(shield=True):
                await self.body_iterator.aclose()
                if not self.settled:
                    await finish(self.run, "cancelled")

    async def events(self):
        run = self.run
        reply = run.reply
        if run.history is None:
            yield message_event("message_start", reply.id)
            if reply.stream_status == "completed":
                yield text_delta(reply.content)
                yield message_event("message_end", reply.id)
            else:
                yield stream_error("STREAM_" + reply.stream_status.upper(), "Check message history")
            return

        started = monotonic()
        first = None
        parts = []
        requests = 0

        def record_attempt(number: int) -> None:
            # RetryPolicy numbers attempts from one, before the first delta.
            nonlocal requests
            requests = number

        try:
            yield message_event("message_start", reply.id)
            try:
                async with aclosing(chunks(run, record_attempt)) as stream:
                    while True:
                        with anyio.fail_after(max(0, MAX_SECONDS - (monotonic() - started))):
                            chunk = await anext(stream, None)
                        if chunk is None:
                            break
                        if not chunk:
                            continue
                        if first is None:
                            first = round((monotonic() - started) * 1000)
                        parts.append(chunk)
                        yield text_delta(chunk)
                answer = "".join(parts)
            except Exception as error:
                # Avoid provider bodies, prompt text, credentials and validation inputs.
                logger.warning(
                    "stream_failure chat=%s type=%s category=%s",
                    reply.id, type(error).__name__, getattr(error, "category", "unknown"),
                )
                # A partial response must never be persisted as complete.
                answer = ""

            # A claim can end the iterator before any text arrives. Use the
            # assignment decision made under the case lock for the SSE event.
            status = await finish(run, "completed" if answer.strip() else "failed", answer)
            self.settled = True
            if status == "completed":
                yield message_event("message_end", reply.id)
            elif status == "cancelled":
                yield stream_error("STREAM_CANCELLED", "Case assignment changed")
            else:
                yield stream_error("AI_PROVIDER_ERROR", "Response interrupted")
        finally:
            logger.info(
                "chat=%s first_delta_ms=%s duration_ms=%s requests=%s input_tokens_est=%s output_tokens_est=%s",
                reply.id,
                first,
                round((monotonic() - started) * 1000),
                requests,
                3 + sum(4 + estimate(text) for _, text in run.history),
                estimate("".join(parts)),
            )
