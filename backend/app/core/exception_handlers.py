import logging
from typing import Any
from collections.abc import Mapping
from fastapi import Request
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.exceptions import AppException
from app.core.error_schemas import ErrorDetail, ErrorResponse


logger = logging.getLogger(__name__)
HTTP_ERROR_CODES = {
    400: "BAD_REQUEST",
    401: "UNAUTHORIZED",
    403: "FORBIDDEN",
    404: "RESOURCE_NOT_FOUND",
    405: "METHOD_NOT_ALLOWED",
    409: "CONFLICT",
    422: "VALIDATION_ERROR",
    500: "INTERNAL_SERVER_ERROR",
    503: "SERVICE_UNAVAILABLE",
}


def build_error_response(
    *,
    status_code: int,
    code: str,
    message: str,
    details: Any = None,
    headers: Mapping[str, str] | None = None,
) -> JSONResponse:
    
    error_detail = ErrorDetail(
        code=code,
        message=message,
        details=details
    )
    
    error_response = ErrorResponse(error=error_detail)

    return JSONResponse(
        status_code=status_code,
        content=error_response.model_dump(mode="json"),
        headers=headers
    )


async def app_exception_handler(
    request: Request,
    exc: AppException,
) -> JSONResponse:
    return build_error_response(
        status_code=exc.status_code,
        code=exc.code,
        message=exc.message,
        details=exc.details,
    )


async def http_exception_handler(
    request: Request,
    exc: StarletteHTTPException,
) -> JSONResponse:

    error_code = HTTP_ERROR_CODES.get(
        exc.status_code,
        "HTTP_ERROR"
    )

    return build_error_response(
        status_code=exc.status_code,
        code=error_code,
        message=str(exc.detail),
        headers=exc.headers,
    )


async def validation_exception_handler(
    request: Request,
    exc: RequestValidationError,
) -> JSONResponse:

    errors = [
        {
            "loc": error["loc"],
            "msg": error["msg"],
            "type": error["type"]
        }
        for error in exc.errors()
    ]

    return build_error_response(
        status_code=422,
        code="VALIDATION_ERROR",
        message="Request validation failed",
        details=errors,
    )


async def unexpected_exception_handler(
    request: Request,
    exc: Exception,
) -> JSONResponse:

    logger.exception(
        "Unhandled exception during %s request",
        request.method,
        exc_info=exc
    )

    return build_error_response(
        status_code=500,
        code="INTERNAL_SERVER_ERROR",
        message="An unexpected error occurred",
    )
