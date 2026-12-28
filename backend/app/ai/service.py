"""Follow-up generation for authorized passenger reports."""

from collections.abc import AsyncIterator

from app.ai.exceptions import AIInvalidResponseError
from app.ai.prompts import build_follow_up_messages
from app.ai.provider import AIProvider
from app.ai.schemas import ConversationContext


async def generate_follow_up(context: ConversationContext, provider: AIProvider) -> str:
    """Return one question or a short acknowledgment without changing case state."""
    text = await provider.complete(build_follow_up_messages(context))
    if not isinstance(text, str) or not text.strip():
        raise AIInvalidResponseError()
    if text.count("؟") + text.count("?") > 1:
        raise AIInvalidResponseError()
    return text


async def stream_follow_up(
    context: ConversationContext, provider: AIProvider
) -> AsyncIterator[str]:
    """Yield plain text on demand. Close the generator if consumption stops early."""
    chunks = provider.stream(build_follow_up_messages(context))
    has_text = False
    try:
        async for chunk in chunks:
            if not isinstance(chunk, str):
                raise AIInvalidResponseError()
            if not chunk:
                continue
            if not chunk.isspace():
                has_text = True
            yield chunk
        if not has_text:
            raise AIInvalidResponseError()
    finally:
        # The protocol permits async iterators without an explicit close method.
        close = getattr(chunks, "aclose", None)
        if close is not None:
            await close()
