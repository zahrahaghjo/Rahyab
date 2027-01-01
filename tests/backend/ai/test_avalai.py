"""Offline AvalAI wire fixtures and CLI checks. Never use a developer's settings."""

import json
import os

import httpx
import pytest

from app.ai.config import AISettings
from app.ai.factory import open_provider
from app.ai.mock_provider import MockProvider
from app.ai.retry import RetryPolicy
from app.ai.schemas import ModelMessage
from app.ai.tokens import conversation_tokens, count_tokens
from scripts import evaluate_avalai as cli

FAKE = "fake-offline-credential"
ENV = {
    "LLM_MODE": "real",
    "LLM_API_KEY": FAKE,
    "LLM_BASE_URL": "https://api.avalai.ir/v1",
    "LLM_MODEL": "deepseek-v4.1-flash",
}
PRIVATE = "private-reasoning"
SUMMARY = {
    "item_specifications": "کیف سرمه‌ای با بند فلزی و سگک شکسته",
    "missing_information": "جنس کیف نامشخص است.",
    "suggested_question": "جنس کیف چه بود؟",
}
USAGE = {"prompt_tokens": 212, "completion_tokens": 49, "total_tokens": 261}


@pytest.fixture(autouse=True)
def isolated(monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(os, "environ", ENV.copy())

    async def blocked(*args, **kwargs):
        pytest.fail("No network transport is allowed")

    monkeypatch.setattr(httpx.AsyncHTTPTransport, "handle_async_request", blocked)


@pytest.fixture
def offline(monkeypatch):
    client = httpx.AsyncClient
    requests = []

    def install(response):
        def handle(request):
            requests.append(request)
            if isinstance(response, Exception):
                raise response
            return response

        monkeypatch.setattr(
            httpx,
            "AsyncClient",
            lambda **kwargs: client(transport=httpx.MockTransport(handle), **kwargs),
        )
        return requests

    return install


def completion(content):
    choice = {
        "message": {"content": content, "reasoning_content": PRIVATE},
        "finish_reason": "stop",
    }
    return httpx.Response(200, json={"choices": [choice], "usage": {**USAGE, "extra": PRIVATE}})


def event(delta, reason=None):
    data = {"choices": [{"delta": delta, "finish_reason": reason}]}
    return "data: " + json.dumps(data, ensure_ascii=False) + "\n\n"


def wire_body(request, stream, *, summary=False):
    assert request.method == "POST"
    assert str(request.url) == "https://api.avalai.ir/v1/chat/completions"
    assert request.headers["authorization"] == "Bearer " + FAKE
    body = json.loads(request.content)
    if summary:
        assert body.pop("thinking") == {"type": "disabled"}
        assert body.pop("response_format") == {"type": "json_object"}
    assert set(body) == {"model", "messages", "stream"}
    assert body["model"] == "deepseek-v4.1-flash" and body["stream"] is stream
    assert all(set(m) == {"role", "content"} for m in body["messages"])
    assert FAKE not in request.content.decode()
    return body["messages"]


@pytest.mark.parametrize(
    "args",
    [
        [],
        ["--live"],
        ["--stream"],
        ["--follow-up"],
        ["--summary"],
        ["--li", "--stream"],
        ["--live", "--check-config"],
        ["--live", "--stream", "--summary"],
        ["--live", "--summary", "--scenario", "unknown"],
    ],
)
async def test_requires_explicit_single_operation(args, offline):
    requests = offline(completion("unused"))
    with pytest.raises(SystemExit) as caught:
        await cli.main(args)
    assert caught.value.code == 2 and not requests


async def test_config_only_and_mock_default(offline, capsys):
    requests = offline(completion("unused"))
    assert await cli.main(["--check-config"]) == 0
    assert FAKE not in capsys.readouterr().out
    os.environ.clear()
    assert await cli.main(["--check-config"]) == 0
    assert "Mock mode" in capsys.readouterr().out
    assert await cli.main(["--live", "--stream"]) == 2
    async with open_provider() as provider:
        assert isinstance(provider, MockProvider)
    assert not requests


@pytest.mark.parametrize(
    "field,value",
    [
        ("LLM_API_KEY", None),
        ("LLM_API_KEY", "  "),
        ("LLM_API_KEY", "<developer-provided-secret>"),
        ("LLM_API_KEY", "invalid\nkey"),
        ("LLM_BASE_URL", "https://other.invalid/v1"),
        ("LLM_BASE_URL", ENV["LLM_BASE_URL"] + "/chat/completions"),
        ("LLM_BASE_URL", ENV["LLM_BASE_URL"] + "/v1"),
        ("LLM_BASE_URL", "http://api.avalai.ir/v1"),
        ("LLM_MODEL", "unknown"),
        ("LLM_MODE", "invalid"),
    ],
)
async def test_invalid_config_never_sends_or_discloses(field, value, offline, capsys, caplog):
    requests = offline(completion("unused"))
    if value is None:
        del os.environ[field]
    else:
        os.environ[field] = value
    for args in (["--check-config"], ["--live", "--follow-up"]):
        assert await cli.main(args) == 2
    assert not requests
    assert FAKE not in capsys.readouterr().out + caplog.text


@pytest.mark.parametrize("scenario", ["missing", "uncertain", "sufficient"])
async def test_follow_up_wire_and_usage(scenario, offline, capsys, caplog):
    os.environ["LLM_BASE_URL"] += "/"
    text = "کیف چه رنگی بود؟"
    requests = offline(completion(text))
    assert await cli.main(["--live", "--follow-up", "--scenario", scenario]) == 0
    (request,) = requests
    messages = wire_body(request, False)
    assert messages[-1]["content"] == cli.SCENARIOS[scenario][-1]
    output = capsys.readouterr().out
    assert PRIVATE not in output and FAKE not in output + caplog.text
    report = json.loads(output)
    assert report["result"] == text and report["provider_attempts"] == 1
    assert report["provider_usage"] == USAGE
    assert report["estimated_input_tokens"] == conversation_tokens(
        [ModelMessage(**m) for m in messages]
    )
    assert report["estimated_output_tokens"] == count_tokens(text)


async def test_structured_summary_uses_real_budget_and_correction(offline, capsys):
    requests = offline(completion(json.dumps(SUMMARY, ensure_ascii=False)))
    assert await cli.main(["--live", "--summary", "--scenario", "corrected"]) == 0
    (request,) = requests
    messages = wire_body(request, False, summary=True)
    assert "بند فلزی" in messages[-2]["content"] and "سگکش شکسته" in messages[-2]["content"]
    assert "سرمه‌ای" in messages[-1]["content"]
    report = json.loads(capsys.readouterr().out)
    assert report["result"] == SUMMARY and report["summary_valid"]
    assert (
        report["estimated_input_tokens"]
        == conversation_tokens([ModelMessage(**m) for m in messages])
        <= 180
    )
    assert report["provider_usage"] == USAGE


async def test_stream_final_text_only_and_usage(offline, capsys):
    parts = ["کی", "ف", " چه رنگی بود؟\n"]
    data = (
        event({"role": "assistant"})
        + event({})
        + event({"content": None, "reasoning_content": PRIVATE})
    )
    data += event({"content": "", "reasoning": PRIVATE})
    data += "".join(event({"content": part}) for part in parts)
    data += event({}, "stop")
    data += (
        "data: "
        + json.dumps({"choices": [], "usage": {**USAGE, "secret": PRIVATE}})
        + "\n\ndata: [DONE]\n\n"
    )
    requests = offline(httpx.Response(200, text=data))
    assert await cli.main(["--live", "--stream"]) == 0
    (request,) = requests
    wire_body(request, True)
    output = capsys.readouterr().out
    assert PRIVATE not in output
    report = json.loads(output)
    assert report["result"] == "".join(parts)
    assert report["text_chunks"] == 3 and report["provider_attempts"] == 1
    assert report["duration_ms"] >= report["first_delta_ms"] >= 0
    assert report["provider_usage"] == USAGE
    assert report["estimated_output_tokens"] == count_tokens("".join(parts))
    assert report["estimated_output_tokens"] != sum(map(count_tokens, parts))


@pytest.mark.parametrize(
    "operation,response,category",
    [
        ("--follow-up", httpx.ConnectTimeout(FAKE), "timeout"),
        ("--stream", httpx.PoolTimeout(FAKE), "timeout"),
        ("--summary", httpx.ConnectTimeout(FAKE), "timeout"),
        ("--follow-up", httpx.Response(401, text=FAKE), "access"),
        ("--summary", httpx.Response(429, text=FAKE), "rate_limit"),
        ("--stream", httpx.Response(200, text=event({"content": "partial"})), "invalid_response"),
        (
            "--stream",
            httpx.Response(
                200, text=event({"content": "partial"}) + 'data: {"error":"private-reasoning"}\n\n'
            ),
            "unknown",
        ),
        ("--summary", completion(json.dumps({**SUMMARY, "extra": PRIVATE})), "invalid_response"),
        ("--follow-up", completion(FAKE), "unsafe_output"),
    ],
)
async def test_single_attempt_and_safe_failure(
    operation, response, category, offline, capsys, caplog
):
    requests = offline(response)
    assert await cli.main(["--live", operation]) == 1
    output = capsys.readouterr().out
    assert FAKE not in output + caplog.text and PRIVATE not in output + caplog.text
    report = json.loads(output)
    assert report["error"] == category and "result" not in report
    assert len(requests) == report["provider_attempts"] == 1
    assert RetryPolicy().max_attempts == 2
    if operation == "--summary" and category == "invalid_response":
        assert report["summary_valid"] is False


async def test_only_safe_usage_fields_are_forwarded():
    usage = {}
    response = httpx.Response(
        200,
        json={
            "choices": [{"message": {"content": "ok"}, "finish_reason": "stop"}],
            "usage": {
                "prompt_tokens": True,
                "completion_tokens": -1,
                "total_tokens": 3,
                "private": PRIVATE,
            },
        },
    )
    async with httpx.AsyncClient(transport=httpx.MockTransport(lambda request: response)) as client:
        async with open_provider(AISettings(), client=client, on_usage=usage.update) as provider:
            assert await provider.complete([ModelMessage(role="user", content="test")]) == "ok"
    assert usage == {"total_tokens": 3}


async def test_offline_key_indicator(offline, capsys):
    requests = offline(completion("unused"))
    assert await cli.main(["--check-config"]) == 0
    assert "API key configured: yes" in capsys.readouterr().out
    os.environ["LLM_API_KEY"] = ""
    assert await cli.main(["--check-config"]) == 2
    assert "API key configured: no" in capsys.readouterr().out
    assert not requests


async def test_stream_displays_persian_before_next_delta(offline, capsys):
    class Body(httpx.AsyncByteStream):
        async def __aiter__(self):
            yield event({"reasoning_content": PRIVATE}).encode()
            yield event({"content": "کوله‌پشتی "}).encode()
            assert capsys.readouterr().err == "کوله‌پشتی "
            yield event({"content": "چه نشانه‌ای داشت؟"}).encode()
            yield event({}, "stop").encode() + b"data: [DONE]\n\n"

    requests = offline(httpx.Response(200, stream=Body()))
    assert await cli.main(["--live", "--stream"]) == 0
    messages = wire_body(requests[0], True)
    assert messages[-1]["content"] == cli.SCENARIOS["backpack"][0]
    captured = capsys.readouterr()
    assert captured.err == "چه نشانه‌ای داشت؟\n"
    report = json.loads(captured.out)
    assert report["result"] == "کوله‌پشتی چه نشانه‌ای داشت؟"
    assert report["text_chunks"] == 2


async def test_stream_blocks_credential_across_chunks(offline, capsys):
    data = (
        event({"content": FAKE[:5]})
        + event({"content": FAKE[5:]})
        + event({}, "stop")
        + "data: [DONE]\n\n"
    )
    requests = offline(httpx.Response(200, text=data))
    assert await cli.main(["--live", "--stream"]) == 1
    captured = capsys.readouterr()
    assert not captured.err.strip() and FAKE not in captured.out
    assert len(requests) == 1


@pytest.mark.parametrize("operation,name", [("follow-up", "missing"), ("summary", "corrected")])
async def test_default_synthetic_inputs(operation, name, offline, capsys):
    text = json.dumps(SUMMARY, ensure_ascii=False) if operation == "summary" else "چه رنگی بود؟"
    requests = offline(completion(text))
    assert await cli.main(["--live", "--" + operation]) == 0
    messages = wire_body(requests[0], False, summary=operation == "summary")
    assert all(any(line in m["content"] for m in messages) for line in cli.SCENARIOS[name])
    assert json.loads(capsys.readouterr().out)["scenario"] == name
