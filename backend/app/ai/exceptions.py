"""AI failures with fixed messages to keep sensitive input out of errors."""

from enum import StrEnum


class ProviderFailure(StrEnum):
    """Diagnostic categories alone cannot establish that replay is safe."""

    UNKNOWN = "unknown"
    ACCESS = "access"
    RATE_LIMIT = "rate_limit"
    SERVER = "server"
    REQUEST = "request"
    NETWORK = "network"
    TIMEOUT = "timeout"
    INVALID_RESPONSE = "invalid_response"
    CLEANUP = "cleanup"


class AIError(Exception):
    message = "AI operation failed."

    def __init__(self) -> None:
        super().__init__(self.message)


class AIProviderError(AIError):
    message = "The AI provider request failed."
    category = ProviderFailure.UNKNOWN

    def __init__(
        self, *, category: ProviderFailure | None = None, safe_to_retry: bool = False
    ) -> None:
        super().__init__()
        self.safe_to_retry = safe_to_retry
        if category is not None:
            self.category = category


class AITimeoutError(AIProviderError):
    category = ProviderFailure.TIMEOUT
    message = "The AI provider request timed out."


class AIInvalidResponseError(AIProviderError):
    category = ProviderFailure.INVALID_RESPONSE
    message = "The AI provider response was invalid or incomplete."


class AIContextError(AIError):
    message = "The conversation context is invalid."
