"""Select a provider for a caller-managed async scope."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager, nullcontext

import httpx

from app.ai.config import AISettings
from app.ai.mock_provider import MockProvider
from app.ai.openai_provider import OpenAIProvider
from app.ai.provider import AIProvider, closing_resource


@asynccontextmanager
async def open_provider(
    settings: AISettings | None = None, *, client: httpx.AsyncClient | None = None
) -> AsyncIterator[AIProvider]:
    """Reuse the provider within the scope. Injected clients stay caller-owned."""
    config = settings if settings is not None else AISettings()
    if config.llm_mode == "mock":
        yield MockProvider()
        return

    manager = (
        nullcontext(client)
        if client is not None
        else closing_resource(httpx.AsyncClient(timeout=30.0))
    )
    async with manager as http:
        yield OpenAIProvider(
            base_url=config.llm_base_url,
            api_key=config.llm_api_key.get_secret_value(),
            model=config.llm_model,
            client=http,
        )
