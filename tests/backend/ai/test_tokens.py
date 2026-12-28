"""Offline regression tests for the bootcamp token estimator."""

import pytest

from app.ai.schemas import ModelMessage
from app.ai.tokens import (
    MESSAGE_OVERHEAD,
    REPLY_PRIMING,
    SUMMARY_MAX_INPUT_TOKENS,
    conversation_tokens,
    count_tokens,
    message_tokens,
)


def test_empty_and_whitespace():
    for text in (None, "", "  ", "\n\t\r\u00a0"):
        assert count_tokens(text) == 0
    assert count_tokens("\tکیف\nblue!  ") == 3


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("کتاب", 1),
        ("کتاب‌ها", 3),
        ("می‌روم", 3),
        ("کیف، مشکی؟", 4),
        ("Hello world!", 5),
        ("کیس هندزفریام جا مونده.", 8),
        ("۱۲۳۴۵ 123456789", 5),
        ("_a_b_", 2),
        ("?!...،", 6),
        ("🎒★🚕", 3),
    ],
)
def test_unicode_pieces(text, expected):
    assert count_tokens(text) == expected


def test_no_unicode_normalization():
    assert count_tokens("é") == 1
    assert count_tokens("e\u0301") == 2


def test_word_length_rounds_up_in_groups_of_four():
    for length, expected in [(1, 1), (4, 1), (5, 2), (8, 2), (9, 3)]:
        assert count_tokens("a" * length) == expected


def test_week_one_message_and_conversation_examples():
    system = ModelMessage(role="system", content=" ".join(["کتاب"] * 5))
    user = ModelMessage(role="user", content=" ".join(["کتاب"] * 10))
    assert message_tokens(user) == 14
    assert conversation_tokens([system, user]) == 26


def test_overhead_is_independent_of_role_and_priming_is_per_request():
    assert MESSAGE_OVERHEAD == 4
    assert conversation_tokens(()) == REPLY_PRIMING == 3
    messages = tuple(
        ModelMessage(role=role, content="bag") for role in ("system", "user", "assistant")
    )
    assert [message_tokens(message) for message in messages] == [5, 5, 5]
    assert conversation_tokens(messages) == 18


@pytest.mark.parametrize(
    ("words", "total", "fits"), [(163, 179, True), (164, 180, True), (165, 181, False)]
)
def test_summary_input_boundary(words, total, fits):
    messages = [
        ModelMessage(role="system", content="one two red blue bag"),
        ModelMessage(role="user", content=" ".join(["کتاب"] * words)),
    ]
    assert SUMMARY_MAX_INPUT_TOKENS == 180
    estimate = conversation_tokens(messages)
    assert estimate == total
    assert (estimate <= SUMMARY_MAX_INPUT_TOKENS) is fits


def test_repeated_estimates_leave_messages_unchanged():
    messages = [
        ModelMessage(role="user", content="  کیف\n"),
        ModelMessage(role="assistant", content="\tblue? "),
    ]
    original = [message.model_copy(deep=True) for message in messages]
    assert conversation_tokens(messages) == conversation_tokens(messages) == 14
    assert messages == original


def test_stream_fragments_can_split_a_word():
    chunks = ("he", "lp")
    assert sum(count_tokens(chunk) for chunk in chunks) == 2
    assert count_tokens("".join(chunks)) == 1
