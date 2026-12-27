from sqlalchemy import Select, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from typing import Generic, TypeVar
from pydantic import BaseModel, Field


T = TypeVar("T")


class PaginationParams(BaseModel):

    page: int = Field(default=1, ge=1)
    page_size: int = Field(default=10, ge=1, le=100)

    @property
    def offset(self) -> int:
        return (self.page - 1) * self.page_size


class PaginatedResponse(BaseModel, Generic[T]):
    items: list[T]
    total: int
    page: int
    page_size: int


async def paginate(
    session: AsyncSession,
    query: Select[tuple[T]],
    params: PaginationParams,
) -> PaginatedResponse[T]:

    count_query = select(func.count()).select_from(
        query.order_by(None).subquery()
    )

    total = await session.scalar(count_query)

    paginated_query = query.limit(params.page_size).offset(params.offset)
    result = await session.scalars(paginated_query)
    items = list(result.all())

    return PaginatedResponse(
        items=items,
        total=total,
        page=params.page,
        page_size=params.page_size
    )