from fastapi.exceptions import RequestValidationError
from fastapi import FastAPI, HTTPException, Query
from httpx import ASGITransport, AsyncClient
import pytest
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.exception_handlers import (
    app_exception_handler,
    http_exception_handler,
    unexpected_exception_handler,
    validation_exception_handler,
)
from app.core.exceptions import AppException


def create_test_app() -> FastAPI:
    app = FastAPI()
    app.add_exception_handler(AppException, app_exception_handler)
    app.add_exception_handler(StarletteHTTPException, http_exception_handler)
    app.add_exception_handler(RequestValidationError, validation_exception_handler)
    app.add_exception_handler(Exception, unexpected_exception_handler)

    @app.get("/http-error")
    async def http_error() -> None:
        raise HTTPException(status_code=404, detail="Missing resource")

    @app.get("/app-error")
    async def app_error() -> None:
        raise AppException(409, "ITEM_ALREADY_RESERVED", "Item is reserved")

    @app.get("/validation")
    async def validation(value: int = Query(ge=1)) -> dict[str, int]:
        return {"value": value}

    @app.get("/unexpected")
    async def unexpected() -> None:
        raise RuntimeError("sensitive internal detail")

    return app


@pytest.mark.asyncio
async def test_http_exception_uses_standard_error_envelope() -> None:
    async with AsyncClient(
        transport=ASGITransport(app=create_test_app()), base_url="http://test"
    ) as client:
        response = await client.get("/http-error")

    assert response.status_code == 404
    assert response.json() == {
        "error": {
            "code": "RESOURCE_NOT_FOUND",
            "message": "Missing resource",
            "details": None,
        }
    }


@pytest.mark.asyncio
async def test_application_exception_preserves_domain_error_code() -> None:
    async with AsyncClient(
        transport=ASGITransport(app=create_test_app()), base_url="http://test"
    ) as client:
        response = await client.get("/app-error")

    assert response.status_code == 409
    assert response.json() == {
        "error": {
            "code": "ITEM_ALREADY_RESERVED",
            "message": "Item is reserved",
            "details": None,
        }
    }


@pytest.mark.asyncio
async def test_validation_error_uses_standard_error_envelope() -> None:
    async with AsyncClient(
        transport=ASGITransport(app=create_test_app()), base_url="http://test"
    ) as client:
        response = await client.get("/validation", params={"value": 0})

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"
    assert response.json()["error"]["message"] == "Request validation failed"
    assert response.json()["error"]["details"][0]["loc"] == ["query", "value"]


@pytest.mark.asyncio
async def test_unexpected_error_does_not_leak_internal_details() -> None:
    async with AsyncClient(
        transport=ASGITransport(app=create_test_app(), raise_app_exceptions=False),
        base_url="http://test",
    ) as client:
        response = await client.get("/unexpected")

    assert response.status_code == 500
    assert response.json() == {
        "error": {
            "code": "INTERNAL_SERVER_ERROR",
            "message": "An unexpected error occurred",
            "details": None,
        }
    }
