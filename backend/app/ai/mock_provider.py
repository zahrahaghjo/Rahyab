"""Deterministic offline text for demos and tests."""

import asyncio
from collections.abc import AsyncIterator, Sequence

from app.ai.exceptions import AIProviderError
from app.ai.schemas import ModelMessage, SummaryResult


def _report(messages: Sequence[ModelMessage]) -> str:
    return " ".join(
        m.content for m in messages if m.role == "user" and not m.content.startswith("[پشتیبان] ")
    )


class MockProvider:
    """Each stream has its own progress. Failure injection is test-only."""

    @staticmethod
    def _chunks(messages: Sequence[ModelMessage]) -> tuple[str, ...]:
        report = _report(messages)
        location = any(word in report for word in ("صندلی", "صندوق", "داشبورد"))
        detail = any(word in report for word in ("بند", "سگک", "برچسب", "لکه", "زیپ"))
        material = any(word in report for word in ("چرمی", "پارچه‌ای", "فلزی", "پلاستیکی"))
        if material and not (detail or location) and not any(
            color in report for color in ("مشکی", "سیاه", "قهوه", "قرمز", "آبی", "سبز", "سفید", "زرد", "خاکستری", "طوسی", "رنگ")
        ):
            return ("وسیلهٔ ", "شما ", "چه رنگی ", "بود؟")
        if location and detail:
            return ("ممنون ", "که جزئیات ", "وسیله رو ", "گفتید.")
        if detail:
            return ("یادتونه ", "وسیله رو ", "کجای ماشین ", "جا گذاشتید؟")
        return ("روی وسیله ", "نشونهٔ خاصی ", "بود که ", "یادتون باشه؟")

    def __init__(self, *, chunk_delay: float = 1.0, fail_after_two: bool = False) -> None:
        self._chunk_delay = chunk_delay
        self._fail_after_two = fail_after_two

    async def stream(self, messages: Sequence[ModelMessage]) -> AsyncIterator[str]:
        for index, chunk in enumerate(self._chunks(messages), start=1):
            await asyncio.sleep(self._chunk_delay)
            yield chunk
            if index == 2 and self._fail_after_two:
                raise AIProviderError()

    async def complete(self, messages: Sequence[ModelMessage]) -> str:
        return "".join(self._chunks(messages))


class SummaryMockProvider(MockProvider):
    """Quote bounded passenger excerpts without inventing item attributes."""

    async def complete(self, messages: Sequence[ModelMessage]) -> str:
        question = "".join(self._chunks(messages))
        needs_detail = question.endswith("؟")
        return SummaryResult(
            item_specifications="گزارش مسافر در حالت آزمایشی: " + _report(messages),
            missing_information="محل یا نشانهٔ وسیله نیاز به بررسی دارد."
            if needs_detail
            else "نیازی نیست",
            suggested_question=question if needs_detail else "نیازی نیست",
        ).model_dump_json()
