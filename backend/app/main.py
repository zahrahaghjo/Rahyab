import asyncio
import logging
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.types import ASGIApp

from app.api.v1.router import api_router
from app.core.config import settings
from app.core.error_schemas import ErrorResponse
from app.core.exception_handlers import (
    app_exception_handler,
    http_exception_handler,
    unexpected_exception_handler,
    validation_exception_handler,
)
from app.core.exceptions import AppException
from app.modules.chat.attempts import recover_interrupted_streams
from app.modules.events.service import relay_forever

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    try:
        await recover_interrupted_streams()
    except Exception:
        logger.exception("Failed to recover interrupted assistant streams")
    relay = asyncio.create_task(relay_forever(settings.event_relay_interval_seconds))
    try:
        yield
    finally:
        relay.cancel()
        with suppress(asyncio.CancelledError):
            await relay


class RahYabAPI(FastAPI):
    def build_middleware_stack(self) -> ASGIApp:
        # Wrap ServerErrorMiddleware too, so browsers can read unexpected 500s.
        return CORSMiddleware(
            super().build_middleware_stack(),
            allow_origins=settings.cors_origins,
            allow_credentials=True,
            allow_methods=["*"],
            allow_headers=["*"],
        )


def create_app() -> FastAPI:
    app = RahYabAPI(
        title="RahYab API",
        version="1.0.0",
        lifespan=lifespan,
        responses={
            422: {"model": ErrorResponse, "description": "Request validation failed"},
            500: {"model": ErrorResponse, "description": "Internal server error"},
        },
    )
    app.add_exception_handler(AppException, app_exception_handler)
    app.add_exception_handler(StarletteHTTPException, http_exception_handler)
    app.add_exception_handler(RequestValidationError, validation_exception_handler)
    app.add_exception_handler(Exception, unexpected_exception_handler)

    @app.get("/health", tags=["health"])
    async def health():
        return {"status": "ok", "service": "rahyab-api"}

    app.include_router(api_router, prefix="/api/v1")
    return app


app = create_app()
