"""Deterministic offline text for demos and tests."""

import asyncio
from collections.abc import AsyncIterator, Sequence

from app.ai.exceptions import AIProviderError
from app.ai.schemas import ModelMessage


class MockProvider:
    """Each stream has its own progress. Failure injection is test-only."""

    _chunks = ("This is ", "an offline ", "test ", "response.")

    def __init__(self, *, chunk_delay: float = 1.0, fail_after_two: bool = False) -> None:
        self._chunk_delay = chunk_delay
        self._fail_after_two = fail_after_two

    async def stream(self, messages: Sequence[ModelMessage]) -> AsyncIterator[str]:
        for index, chunk in enumerate(self._chunks, start=1):
            await asyncio.sleep(self._chunk_delay)
            yield chunk
            if index == 2 and self._fail_after_two:
                raise AIProviderError()

    async def complete(self, messages: Sequence[ModelMessage]) -> str:
        return "".join(self._chunks)
