"""Offline summary of bounded Persian passenger excerpts. No model or network calls."""

import re
from collections.abc import Sequence

from app.ai.schemas import ModelMessage, SummaryResult

_COLOR = re.compile(
    r"(?<!\w)(?:سرمه[‌ ]?ای|سورمه[‌ ]?ای|مشکی|سیاه|سفید|قرمز|آبی|سبز|زرد|صورتی|"
    r"خاکستری|طوسی|نقره‌ای|طلایی|قهوه‌ای|بنفش|نارنجی)(?:ه)?(?!\w)"
)
_ITEM = re.compile(
    r"هندزفری|هدفون|ایرپاد|کیس|گوشی|موبایل|کیف|کوله|عینک|کلید|ساعت|لپ‌تاپ|چمدان|کارت|کتاب|چتر"
)
_UNCERTAIN = re.compile(r"شاید|احتمال|فکر می|مطمئن نیست|یادم نیست|نمی‌دونم|نمی‌دانم")
_MARK = re.compile(r"بند|سگک|برچسب|لکه|زیپ|خش|نوشته|نقش|آرم|طرح|پارگی")
_LOCATION = re.compile(r"صندلی|صندوق|داشبورد|کف ماشین|کف خودرو|کنار در")


def _facts(messages: Sequence[ModelMessage]) -> list[str]:
    facts: list[str] = []
    for message in messages:
        if message.role != "user" or message.content.startswith("[پشتیبان] "):
            continue
        text = message.content.removeprefix("[گزارش پیشین] ").removeprefix("[اصلاح مسافر] ")
        for part in re.split(r"[.!؟?\n]+", text):
            part = part.strip()
            if not part or part in facts:
                continue
            # Replace only an explicit item colour correction, never a guessed colour.
            if re.search(r"اشتباه|اصلاح|در واقع", part) and not _UNCERTAIN.search(part):
                colors = list(_COLOR.finditer(part))
                if colors and not _MARK.search(part) and "نیست" not in part:
                    color = colors[-1].group().removesuffix("ه")
                    for i, old in enumerate(facts):
                        match = _COLOR.search(old)
                        if match and _ITEM.search(old) and not _MARK.search(old[: match.start()]):
                            facts[i] = _COLOR.sub(color, old, count=1)
                            break
                    else:
                        facts.append(part)
                    continue
            if not re.fullmatch(
                r"(?:عکسش (?:رو|را) پیدا کردم|(?:هنوز )?خبری (?:شده|نشده)|(?:لطفاً )?پیگیری کنید)",
                part,
            ):
                facts.append(part)
    return facts


def offline_summary(messages: Sequence[ModelMessage]) -> SummaryResult:
    facts = _facts(messages)
    report = "، ".join(facts) or "مشخصات وسیله از مسافر دریافت نشده است."
    gaps = []
    if not _ITEM.search(report):
        gaps.append(("نوع وسیله", "چه وسیله‌ای جا گذاشتید؟"))
    if _UNCERTAIN.search(report):
        gaps.append(("جزئیات نامطمئن گزارش", "کدام مشخصات وسیله را با اطمینان به یاد دارید؟"))
    if not _COLOR.search(report):
        gaps.append(("رنگ", "وسیله چه رنگی بود؟"))
    if not _LOCATION.search(report):
        gaps.append(("محل جا ماندن", "وسیله را کجای خودرو جا گذاشتید؟"))
    if not _MARK.search(report):
        gaps.append(("نشانهٔ متمایز", "وسیله چه نشانهٔ خاصی داشت؟"))
    if re.search("هندزفری|هدفون|گوشی|ایرپاد|موبایل|لپ‌تاپ", report) and not re.search(
        r"سامسونگ|اپل|شیائومی|سونی|آیفون|هواوی|نوکیا|جی‌بی‌ال|[a-zA-Z]+\d+", report
    ):
        gaps.append(("برند یا مدل", "برند یا مدل وسیله را به خاطر دارید؟"))
    return SummaryResult(
        item_specifications=report,
        missing_information="، ".join(label for label, _ in gaps) or "نیازی نیست",
        suggested_question=gaps[0][1] if gaps else "نیازی نیست",
    )
