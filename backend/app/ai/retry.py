"""Bounded provider retries for verified pre-transmission failures."""

import asyncio
import math
from collections.abc import Awaitable, Callable, Iterator
from dataclasses import dataclass

from app.ai.exceptions import AIProviderError, ProviderFailure


@dataclass(frozen=True)
class RetryPolicy:
    max_attempts: int = 2
    initial_delay: float = 0.25
    sleep: Callable[[float], Awaitable[None]] = asyncio.sleep
    on_attempt: Callable[[int], None] | None = None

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
        return True
