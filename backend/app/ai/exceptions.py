"""AI failures with fixed messages to keep sensitive input out of errors."""


class AIError(Exception):
    message = "AI operation failed."

    def __init__(self) -> None:
        super().__init__(self.message)


class AIProviderError(AIError):
    message = "The AI provider request failed."


class AITimeoutError(AIProviderError):
    message = "The AI provider request timed out."


class AIInvalidResponseError(AIProviderError):
    message = "The AI provider response was invalid or incomplete."


class AIContextError(AIError):
    message = "The conversation context is invalid."
