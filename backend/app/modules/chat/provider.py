"""Delegate generation and provider selection to the shared AI module."""

from collections.abc import Callable
from contextlib import aclosing


async def generate(case_id, history, *, on_attempt: Callable[[int], None]):
    # Keep history and saved messages available if AI is not installed yet.
    from app.ai.factory import open_provider
    from app.ai.retry import RetryPolicy
    from app.ai.schemas import ConversationContext, PublicMessage
    from app.ai.service import stream_follow_up

    context = ConversationContext(
        case_id=case_id,
        messages=tuple(
            PublicMessage(case_id=case_id, role=role, content=text) for role, text in history
        ),
    )
    async with open_provider() as provider:
        async with aclosing(
            stream_follow_up(
                context,
                provider,
                expected_case_id=case_id,
                retry=RetryPolicy(on_attempt=on_attempt),
            )
        ) as chunks:
            async for chunk in chunks:
                yield chunk
