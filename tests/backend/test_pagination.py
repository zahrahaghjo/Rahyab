from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.pagination import PaginationParams, paginate
from app.models.user import User


def test_pagination_params_calculate_offset() -> None:
    params = PaginationParams(page=3, page_size=20)

    assert params.offset == 40


def test_pagination_params_reject_invalid_bounds() -> None:
    with pytest.raises(ValidationError):
        PaginationParams(page=0)

    with pytest.raises(ValidationError):
        PaginationParams(page_size=101)


@pytest.mark.asyncio
async def test_paginate_returns_total_and_requested_page() -> None:
    session = AsyncMock(spec=AsyncSession)
    session.scalar.return_value = 3
    session.scalars.return_value = SimpleNamespace(all=lambda: ["first", "second"])

    response = await paginate(
        session,
        select(User.id),
        PaginationParams(page=2, page_size=2),
    )

    assert response.items == ["first", "second"]
    assert response.total == 3
    assert response.page == 2
    assert response.page_size == 2
    session.scalar.assert_awaited_once()
    session.scalars.assert_awaited_once()
