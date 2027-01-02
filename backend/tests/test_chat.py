"""Use the same login, cookie and Origin validation as Auth/Trips."""

from uuid import uuid4

import pytest
import pytest_asyncio
from sqlalchemy import func, select

from app.core.config import settings
from app.models import Case, ChatAttempt, Message, RealtimeEvent
from app.modules.auth.security import create_access_token
from app.modules.chat.attempts import recover_interrupted_streams

pytestmark = pytest.mark.asyncio


async def login(client, username):
    response = await client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": username + "-password"},
    )
    assert response.status_code == 200
    assert settings.auth_cookie_name in client.cookies


@pytest_asyncio.fixture
async def case_id(session_factory, accounts_and_trips):
    async with session_factory.begin() as session:
        connection = await session.connection()
        for table in (
            Case.__table__,
            Message.__table__,
            ChatAttempt.__table__,
            RealtimeEvent.__table__,
        ):
            await connection.run_sync(table.create)
        case = Case(
            passenger_id=accounts_and_trips["passenger_a_id"],
            trip_id=accounts_and_trips["passenger_a_shared_trip_id"],
            item_type="bag",
            description="Lost bag",
        )
        session.add(case)
        await session.flush()
        session.add_all(
            [
                Message(
                    case_id=case.id,
                    sender_id=case.passenger_id,
                    role="passenger",
                    content="public question",
                    visibility="public",
                ),
                Message(
                    case_id=case.id,
                    sender_id=accounts_and_trips["agent_id"],
                    role="agent",
                    content="private note",
                    visibility="internal",
                ),
            ]
        )
    return case.id


async def check_denied(client, case_id, status, code):
    prefix = f"/api/v1/cases/{case_id}"
    for response in (
        await client.get(prefix + "/messages"),
        await client.post(
            prefix + "/chat/stream", json={"content": "hi", "client_message_id": str(uuid4())}
        ),
        await client.post(prefix + "/chat/retry", json={"message_id": str(uuid4())}),
    ):
        assert response.status_code == status
        assert response.json()["error"]["code"] == code


async def check_stream_denied(client, case_id, status, code):
    prefix = f"/api/v1/cases/{case_id}"
    for response in (
        await client.post(
            prefix + "/chat/stream", json={"content": "hi", "client_message_id": str(uuid4())}
        ),
        await client.post(prefix + "/chat/retry", json={"message_id": str(uuid4())}),
    ):
        assert response.status_code == status
        assert response.json()["error"]["code"] == code


async def test_login_and_history(client, case_id):
    await login(client, "passenger-a")
    response = await client.get(f"/api/v1/cases/{case_id}/messages")
    assert response.status_code == 200
    assert response.json()["total"] == 1
    assert response.json()["items"][0]["content"] == "public question"
    assert "private note" not in response.text
    assert (await client.post("/api/v1/auth/logout")).status_code == 204
    await check_denied(client, case_id, 401, "UNAUTHORIZED")


async def test_restart_recovers_orphaned_streaming_reply(
    client, case_id, session_factory
):
    async with session_factory.begin() as session:
        question = await session.scalar(
            select(Message).where(
                Message.case_id == case_id, Message.role == "passenger"
            )
        )
        reply = Message(
            case_id=case_id,
            role="assistant",
            visibility="public",
            content="",
            stream_status="streaming",
        )
        session.add(reply)
        await session.flush()
        session.add(
            ChatAttempt(
                reply_id=reply.id,
                source_id=question.id,
                question_id=question.id,
                assignment_version=0,
            )
        )
        reply_id = reply.id

    assert await recover_interrupted_streams(session_factory) == 1

    async with session_factory() as session:
        saved = await session.get(Message, reply_id)
        assert saved is not None and saved.stream_status == "failed"

    await login(client, "passenger-a")
    response = await client.get(f"/api/v1/cases/{case_id}/messages")
    assert response.status_code == 200
    reply_row = next(
        item for item in response.json()["items"] if item["id"] == str(reply_id)
    )
    assert reply_row["stream_status"] == "failed"
    assert reply_row["can_retry"] is True


async def test_missing_invalid_expired_cookies(client, accounts_and_trips, monkeypatch):
    user = accounts_and_trips["passenger_a_id"]
    # A valid Authorization header alone must never replace the cookie.
    client.headers["Authorization"] = "Bearer " + create_access_token(user)
    await check_denied(client, uuid4(), 401, "UNAUTHORIZED")
    client.cookies.set(settings.auth_cookie_name, "invalid")
    await check_denied(client, uuid4(), 401, "UNAUTHORIZED")
    monkeypatch.setattr(settings, "access_token_expire_seconds", -60)
    client.cookies.set(settings.auth_cookie_name, create_access_token(user))
    await check_denied(client, uuid4(), 401, "UNAUTHORIZED")


@pytest.mark.parametrize(
    "username,status,code",
    [
        ("agent-a", 403, "FORBIDDEN"),
        ("passenger-b", 404, "CASE_NOT_FOUND"),
    ],
)
async def test_role_and_owner(client, case_id, session_factory, username, status, code):
    await login(client, username)
    if status == 403:
        history = await client.get(f"/api/v1/cases/{case_id}/messages")
        assert history.status_code == 200
        assert [item["content"] for item in history.json()["items"]] == ["public question"]
        assert "private note" not in history.text
        await check_stream_denied(client, case_id, status, code)
    else:
        await check_denied(client, case_id, status, code)
    async with session_factory() as session:
        assert await session.scalar(select(func.count()).select_from(Message)) == 2
        assert await session.scalar(select(func.count()).select_from(ChatAttempt)) == 0


async def test_chat_origin(client, case_id):
    await login(client, "passenger-a")
    del client.headers["Origin"]
    for headers in ({}, {"Origin": "https://untrusted.invalid"}):
        for operation, payload in (
            ("stream", {"content": "hi", "client_message_id": str(uuid4())}),
            ("retry", {"message_id": str(uuid4())}),
        ):
            response = await client.post(
                f"/api/v1/cases/{case_id}/chat/{operation}", json=payload, headers=headers
            )
            assert response.status_code == 403
            assert response.json()["error"]["code"] == "CSRF_VALIDATION_FAILED"
