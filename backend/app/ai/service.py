"""Follow-up generation for authorized passenger reports."""

from collections.abc import AsyncIterator

from app.ai.exceptions import AIInvalidResponseError
from app.ai.prompts import build_follow_up_messages
from app.ai.provider import AIProvider, closing_resource
from app.ai.schemas import ConversationContext


def _question_marks(text: str) -> int:
    return text.count("؟") + text.count("?")


async def generate_follow_up(context: ConversationContext, provider: AIProvider) -> str:
    """Return one question or a short acknowledgment without changing case state."""
    text = await provider.complete(build_follow_up_messages(context))
    if not isinstance(text, str) or not text.strip():
        raise AIInvalidResponseError()
    if _question_marks(text) > 1:
        raise AIInvalidResponseError()
    return text


async def stream_follow_up(
    context: ConversationContext, provider: AIProvider
) -> AsyncIterator[str]:
    """Yield plain text on demand. Close the generator if consumption stops early."""
    chunks = provider.stream(build_follow_up_messages(context))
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
            yield chunk
        if not has_text:
            raise AIInvalidResponseError()
