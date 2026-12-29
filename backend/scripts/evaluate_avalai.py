"""One explicitly authorized AvalAI evaluation using only synthetic conversation data."""

import argparse
import asyncio
import json
import sys
from contextlib import aclosing
from time import perf_counter
from uuid import uuid4

from pydantic import ValidationError

from app.ai.config import AISettings
from app.ai.exceptions import AIContextError, AIInvalidResponseError, AIProviderError
from app.ai.factory import open_provider
from app.ai.prompts import build_follow_up_messages
from app.ai.retry import RetryPolicy
from app.ai.schemas import ConversationContext, PublicMessage
from app.ai.service import generate_follow_up, stream_follow_up
from app.ai.summarization import SUMMARY_JSON_PROMPT, generate_summary
from app.ai.summary_context import build_summary_messages
from app.ai.tokens import conversation_tokens, count_tokens

BASE_URL = "https://api.avalai.ir/v1"
MODEL = "deepseek-v4.1-flash"
SCENARIOS = {
    "missing": ("فکر کنم کیفم رو توی ماشین جا گذاشتم.",),
    "backpack": ("یه کوله‌پشتی مشکی روی صندلی عقب ماشین جا گذاشتم.",),
    "corrected": (
        "یه کیف مشکی روی صندلی عقب جا گذاشتم.",
        "یه بند فلزی داشت که سگکش شکسته بود.",
        "اشتباه گفتم، رنگ کیفم سرمه‌ای بود.",
    ),
    "uncertain": ("فکر کنم هندزفریم زیر صندلی جلو افتاده باشه، ولی مطمئن نیستم.",),
    "sufficient": ("یک کیف سرمه‌ای با بند فلزی و سگک شکسته روی صندلی عقب سمت راست جا گذاشتم.",),
}


def parse_args(argv: list[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    operations = parser.add_mutually_exclusive_group(required=True)
    for name in ("check-config", "follow-up", "stream", "summary"):
        operations.add_argument("--" + name, action="store_const", dest="operation", const=name)
    parser.add_argument("--scenario", choices=SCENARIOS)
    parser.add_argument("--live", action="store_true", help="Allow one potentially paid request")
    args = parser.parse_args(argv)
    if args.operation == "check-config" and args.live:
        parser.error("--check-config is offline. Omit --live.")
    if args.operation != "check-config" and not args.live:
        parser.error("Evaluation requires explicit --live. Use --check-config offline.")
    if args.scenario is None:
        args.scenario = {"stream": "backpack", "summary": "corrected"}.get(
            args.operation, "missing"
        )
    return args


def scenario(name: str) -> ConversationContext:
    case_id = uuid4()
    return ConversationContext(
        case_id=case_id,
        messages=tuple(
            PublicMessage(case_id=case_id, role="passenger", content=text)
            for text in SCENARIOS[name]
        ),
    )


def preview(chunk: str, key: str) -> str:
    """Hold back a possible key prefix split across deltas. Keep stdout machine-readable."""
    if key in chunk:
        raise ValueError("Unsafe output")
    length = min(len(chunk), len(key) - 1)
    while length and not chunk.endswith(key[:length]):
        length -= 1
    visible = chunk[: len(chunk) - length]
    if visible:
        print(
            "".join(c for c in visible if c.isprintable() or c in "\n\t\u200c"),
            end="",
            file=sys.stderr,
            flush=True,
        )
    return chunk[len(visible) :]


async def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    try:
        settings = AISettings()
    except ValidationError as exc:
        fields = {e["loc"][0] for e in exc.errors(include_input=False) if e["loc"]}
        if "llm_api_key" in fields:
            print(f"AvalAI / {MODEL} | Configuration incomplete | API key configured: no")
        else:
            print("Invalid AI settings. Check LLM_MODE, LLM_BASE_URL and LLM_MODEL.")
        return 2
    except (ValueError, OSError):
        print("Invalid AI settings. Check LLM_MODE, LLM_BASE_URL, LLM_MODEL and LLM_API_KEY.")
        return 2
    if settings.llm_mode == "mock":
        print("Mock mode. AvalAI is disabled. API key configured: no (inactive). No request sent.")
        return 2 if args.live else 0
    if settings.llm_base_url.rstrip("/") != BASE_URL or settings.llm_model != MODEL:
        print(f"Expected LLM_BASE_URL={BASE_URL} and LLM_MODEL={MODEL}. No request sent.")
        return 2
    key = settings.llm_api_key.get_secret_value()
    if not key.isascii() or not key.isprintable() or " " in key or key.startswith("<"):
        print("Invalid or placeholder LLM_API_KEY. API key configured: no. No request sent.")
        return 2
    if not args.live:
        print(
            f"AvalAI / {MODEL} | Configuration valid locally | API key configured: yes. "
            "Credentials unverified. No request sent."
        )
        return 0

    context = scenario(args.scenario)
    case_id = context.case_id
    summary = args.operation == "summary"
    messages = (
        build_summary_messages(context, expected_case_id=case_id, system_prompt=SUMMARY_JSON_PROMPT)
        if summary
        else build_follow_up_messages(context, expected_case_id=case_id)
    )
    attempts: list[int] = []
    retry = RetryPolicy(max_attempts=1, on_attempt=attempts.append)
    usage: dict[str, int] = {}
    chunks: list[str] = []
    report = {
        "provider": "AvalAI",
        "configuration": "valid locally",
        "api_key_configured": "yes",
        "model": MODEL,
        "operation": args.operation,
        "scenario": args.scenario,
        "estimated_input_tokens": conversation_tokens(messages),
    }
    start = perf_counter()
    try:
        async with open_provider(
            settings, operation="summary" if summary else "follow_up", on_usage=usage.update
        ) as provider:
            if summary:
                result = await generate_summary(
                    context, provider, expected_case_id=case_id, retry=retry
                )
                text = result.model_dump_json()
                report["summary_valid"] = True
                report["result"] = result.model_dump()
            elif args.operation == "stream":
                stream = stream_follow_up(context, provider, expected_case_id=case_id, retry=retry)
                pending = ""
                async with aclosing(stream):
                    async for chunk in stream:
                        if not chunks:
                            report["first_delta_ms"] = round((perf_counter() - start) * 1000)
                        chunks.append(chunk)
                        pending = preview(pending + chunk, key)
                if pending:
                    print(pending, end="", file=sys.stderr, flush=True)
                text = "".join(chunks)
                report["result"] = text
            else:
                text = await generate_follow_up(
                    context, provider, expected_case_id=case_id, retry=retry
                )
                report["result"] = text
        report["estimated_output_tokens"] = count_tokens(text)
    except AIProviderError as exc:
        report["error"] = exc.category.value
        if summary and isinstance(exc, AIInvalidResponseError):
            report["summary_valid"] = False
    except AIContextError:
        report["error"] = "invalid_context"
    except Exception:
        # Never echo third-party exceptions or request details at this CLI boundary.
        report["error"] = "evaluation_failed"
    report["duration_ms"] = round((perf_counter() - start) * 1000)
    report["provider_attempts"] = len(attempts)
    report["provider_usage"] = usage or None
    if args.operation == "stream":
        report["text_chunks"] = len(chunks)
        if chunks:
            print(file=sys.stderr, flush=True)
    if "error" in report or key in str(report.get("result", "")):
        report.pop("result", None)
        report.setdefault("error", "unsafe_output")
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return int("error" in report)


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
