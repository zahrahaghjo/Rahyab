"""Bounded provider retries for verified pre-transmission failures."""

import asyncio
import math
from collections.abc import Awaitable, Callable, Iterator, Sequence
from dataclasses import dataclass

from app.ai.exceptions import AIProviderError, ProviderFailure
from app.ai.provider import AIProvider
from app.ai.schemas import ModelMessage


@dataclass(frozen=True)
class RetryPolicy:
    max_attempts: int = 2
    initial_delay: float = 0.25
    sleep: Callable[[float], Awaitable[None]] = asyncio.sleep
    on_attempt: Callable[[int], None] | None = None
    can_retry: Callable[[], Awaitable[bool]] | None = None

    def __post_init__(self) -> None:
        if type(self.max_attempts) is not int or not 1 <= self.max_attempts <= 5:
            raise ValueError("Expected 1 to 5 total attempts.")
        if not math.isfinite(self.initial_delay) or self.initial_delay < 0:
            raise ValueError("Expected a finite nonnegative delay.")

    def attempts(self) -> Iterator[int]:
        for number in range(1, self.max_attempts + 1):
            if self.on_attempt is not None:
                self.on_attempt(number)
            yield number

    async def wait_for_retry(self, error: AIProviderError, attempt: int) -> bool:
        if (
            attempt >= self.max_attempts
            or error.safe_to_retry is not True
            or error.category not in (ProviderFailure.NETWORK, ProviderFailure.TIMEOUT)
        ):
            return False
        await self.sleep(min(2.0, self.initial_delay * 2 ** (attempt - 1)))
        return self.can_retry is None or await self.can_retry()

    async def complete(self, provider: AIProvider, messages: Sequence[ModelMessage]) -> str:
        """Retry transport failures only. Parse and validate the response once."""
        for attempt in self.attempts():
            try:
                return await provider.complete(messages)
            except AIProviderError as error:
                if not await self.wait_for_retry(error, attempt):
                    raise
        raise AIProviderError()
