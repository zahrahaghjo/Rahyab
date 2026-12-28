"""Transport-independent interface for real and offline text generation."""

from collections.abc import AsyncIterator, Sequence
from contextlib import asynccontextmanager
from typing import Protocol, TypeVar

from app.ai.exceptions import AIProviderError, ProviderFailure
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


_T = TypeVar("_T")


@asynccontextmanager
async def closing_resource(resource: _T) -> AsyncIterator[_T]:
    """Close an owned resource without replacing an active failure or cancellation."""
    close = getattr(resource, "aclose", None)
    if close is None:
        yield resource
        return
    try:
        yield resource
    except BaseException as original:
        try:
            await close()
        except Exception:
            # Keep the primary failure, but never replay after unsuccessful cleanup.
            if isinstance(original, AIProviderError):
                original.safe_to_retry = False
        raise
    try:
        await close()
        return
    except Exception:
        # Discard sensitive cleanup details before raising outside the handler.
        pass
    raise AIProviderError(category=ProviderFailure.CLEANUP)
