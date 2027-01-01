"""Follow-up generation for authorized passenger reports."""

from collections.abc import AsyncIterator, Callable
from uuid import UUID

from app.ai.exceptions import AIInvalidResponseError, AIProviderError
from app.ai.prompts import build_follow_up_messages
from app.ai.provider import AIProvider, closing_resource
from app.ai.retry import RetryPolicy
from app.ai.schemas import ConversationContext
from app.ai.tokens import conversation_tokens


def _question_marks(text: str) -> int:
    return text.count("؟") + text.count("?")


async def generate_follow_up(
    context: ConversationContext,
    provider: AIProvider,
    *,
    expected_case_id: UUID,
    retry: RetryPolicy = RetryPolicy(),
) -> str:
    """Return one question or a short acknowledgment without changing case state."""
    messages = build_follow_up_messages(context, expected_case_id=expected_case_id)
    text = await retry.complete(provider, messages)
    if not isinstance(text, str) or not text.strip():
        raise AIInvalidResponseError()
    if _question_marks(text) > 1:
        raise AIInvalidResponseError()
    return text


async def stream_follow_up(
    context: ConversationContext,
    provider: AIProvider,
    *,
    expected_case_id: UUID,
    retry: RetryPolicy = RetryPolicy(),
    on_request: Callable[[int, int], None] | None = None,
) -> AsyncIterator[str]:
    """Yield plain text on demand. Close the generator if consumption stops early."""
    messages = build_follow_up_messages(context, expected_case_id=expected_case_id)
    input_tokens = conversation_tokens(messages) if on_request else 0
    delivered = False
    for attempt in retry.attempts():
        if on_request:
            on_request(attempt, input_tokens)
        try:
            chunks = provider.stream(messages)
            has_text = False
            marks = 0
            async with closing_resource(chunks):
                async for chunk in chunks:
                    if not isinstance(chunk, str):
                        raise AIInvalidResponseError()
                    if not chunk:
                        continue
                    if not chunk.isspace():
                        has_text = True
                    marks += _question_marks(chunk)
                    if marks > 1:
                        raise AIInvalidResponseError()
                    delivered = True
                    yield chunk
                if not has_text:
                    raise AIInvalidResponseError()
            return
        except AIProviderError as error:
            if delivered or not await retry.wait_for_retry(error, attempt):
                raise
