"""Follow-up generation for authorized passenger reports."""

from collections.abc import AsyncIterator
from uuid import UUID

from app.ai.exceptions import AIInvalidResponseError, AIProviderError
from app.ai.prompts import build_follow_up_messages
from app.ai.provider import AIProvider, closing_resource
from app.ai.retry import RetryPolicy
from app.ai.schemas import ConversationContext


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
    for attempt in retry.attempts():
        try:
            text = await provider.complete(messages)
            break
        except AIProviderError as error:
            if not await retry.wait_for_retry(error, attempt):
                raise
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
) -> AsyncIterator[str]:
    """Yield plain text on demand. Close the generator if consumption stops early."""
    messages = build_follow_up_messages(context, expected_case_id=expected_case_id)
    delivered = False
    for attempt in retry.attempts():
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
