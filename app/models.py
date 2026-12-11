# app/models.py
"""Pydantic request/response models."""
from typing import Annotated, Literal, Optional

from pydantic import BaseModel, Field, StringConstraints

# Limits keep a single request from blowing up the prompt size / cost.
MAX_QUESTION_CHARS = 2000
MAX_MESSAGE_CHARS = 8000
MAX_HISTORY_MESSAGES = 50


class ChatMessage(BaseModel):
    """One prior turn. Only user/assistant roles: clients can't inject system prompts."""
    role: Literal["user", "assistant"]
    content: Annotated[str, StringConstraints(max_length=MAX_MESSAGE_CHARS)]


class QuestionRequest(BaseModel):
    question: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_QUESTION_CHARS)
    ]
    chat_history: Optional[list[ChatMessage]] = Field(default=None, max_length=MAX_HISTORY_MESSAGES)


class AnswerResponse(BaseModel):
    answer: str
    sources: list[str]
