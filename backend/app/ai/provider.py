"""Transport-independent interface for real and offline text generation."""

from collections.abc import AsyncIterator, Sequence
from typing import Protocol

from app.ai.schemas import ModelMessage


class AIProvider(Protocol):
    """Release resources on success, failure, cancellation or early stream close.

    Propagate cancellation after cleanup. Raise AIProviderError for provider
    failures, AITimeoutError for timeouts and AIInvalidResponseError for
    malformed or incomplete output. Never include request or response data.
    """

    def stream(self, messages: Sequence[ModelMessage]) -> AsyncIterator[str]:
        """Yield incremental text for direct use with async for.

        End normally only after a valid finish. A truncated stream must
        raise even if some text has already been yielded.
        """
        ...

    async def complete(self, messages: Sequence[ModelMessage]) -> str:
        """Return the full text only after a valid finish."""
        ...
