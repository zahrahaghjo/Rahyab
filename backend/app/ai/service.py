"""Non-streaming assistance for passenger reports."""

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
