"""Deterministic token estimates from Week 1, Exercise 3."""

import math
import re
from collections.abc import Sequence

from app.ai.schemas import ModelMessage

MESSAGE_OVERHEAD = 4
REPLY_PRIMING = 3
SUMMARY_MAX_INPUT_TOKENS = 180

_PIECE = re.compile(r"\w+|[^\w\s]")


def count_tokens(text: str | None) -> int:
    """Estimate raw text without normalization or message overhead."""
    total = 0
    for piece in _PIECE.findall(text or ""):
        if piece[0].isalnum() or piece[0] == "_":
            total += math.ceil(len(piece) / 4)
        else:
            total += 1
    return total


def message_tokens(message: ModelMessage) -> int:
    """Count one model-facing message, including its fixed overhead."""
    return MESSAGE_OVERHEAD + count_tokens(message.content)


def conversation_tokens(messages: Sequence[ModelMessage]) -> int:
    """Estimate the entire input, including reply priming exactly once."""
    return REPLY_PRIMING + sum(message_tokens(message) for message in messages)
