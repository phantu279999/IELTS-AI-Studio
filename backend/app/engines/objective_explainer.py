"""Grounded AI Error Classification & Vietnamese Explanations for Reading & Listening.

IMPORTANT:
    - This module NEVER grades right/wrong answers (that is strictly handled by
      `answer_engine.py` deterministically).
    - It is invoked ONLY AFTER deterministic grading, ONLY for incorrect questions,
      using low/zero `thinking_budget` for speed and token efficiency.
    - Every quoted excerpt (`passage_quote`) is verified in Python against the
      provided passage or transcript; ungrounded quotes are stripped automatically.
"""

from __future__ import annotations

import re
from typing import Any, Literal

from pydantic import BaseModel, Field

from .llm_base import LLMProvider, LLMUsageStats, invoke_llm_json

ErrorCategory = Literal[
    "distractor",
    "paraphrase_missed",
    "false_vs_not_given",
    "word_limit_exceeded",
    "spelling_or_grammar",
    "detail_misread",
    "unanswered",
    "other",
]


class WrongAnswerInput(BaseModel):
    question_id: str
    question_number: int
    question_type: str
    prompt: str
    user_answer: str
    accepted_answers: list[str]
    failure_reason: str | None = None


class WrongAnswerExplanation(BaseModel):
    question_id: str
    error_category: ErrorCategory
    passage_quote: str = Field(
        default="",
        description="Exact verbatim quote from the provided passage or transcript supporting the correct answer.",
    )
    explanation_vi: str = Field(
        description="Concise Vietnamese explanation of why the student's answer was wrong and how the quote proves the correct answer."
    )


class WrongAnswerExplanationsResponse(BaseModel):
    explanations: list[WrongAnswerExplanation] = Field(default_factory=list)


class ObjectiveExplanationResult(BaseModel):
    explanations_by_qid: dict[str, WrongAnswerExplanation] = Field(default_factory=dict)
    dropped_hallucinated_quotes: int = 0
    model_version: str = ""
    token_usage: LLMUsageStats = Field(default_factory=LLMUsageStats)


def _norm(text: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9'\s]+", " ", text or "")
    return re.sub(r"\s+", " ", cleaned).strip().lower()


class ObjectiveExplanationEngine:
    """Generates fast, passage-grounded Vietnamese error explanations for wrong R/L answers."""

    def __init__(
        self,
        provider: LLMProvider,
        *,
        thinking_budget: int = 0,
    ) -> None:
        self.provider = provider
        self.thinking_budget = max(0, thinking_budget)

    async def explain_wrong_answers(
        self,
        *,
        skill: Literal["reading", "listening"],
        source_text: str,
        wrong_items: list[WrongAnswerInput],
    ) -> ObjectiveExplanationResult:
        if not wrong_items:
            return ObjectiveExplanationResult(model_version=self.provider.model_version)

        source_label = "READING PASSAGE" if skill == "reading" else "LISTENING TRANSCRIPT"
        items_block = "\n".join(
            f"- question_id={item.question_id} (Q{item.question_number}, type={item.question_type}):\n"
            f"  Prompt: {item.prompt}\n"
            f"  Student answer: {item.user_answer!r} (failure_reason={item.failure_reason})\n"
            f"  Official accepted answers: {item.accepted_answers}"
            for item in wrong_items
        )

        system_prompt = (
            f"You are an IELTS {skill.capitalize()} tutor explaining ONLY incorrect answers. "
            "Do NOT re-grade answers; the official answer key is final. "
            "For each wrong question, classify the error into `error_category` "
            "(e.g. distractor, paraphrase_missed, false_vs_not_given, word_limit_exceeded, "
            "spelling_or_grammar, detail_misread, unanswered, other), copy a SHORT EXACT VERBATIM "
            f"quote from the provided {source_label} into `passage_quote` (NEVER invent quotes "
            "outside the provided text), and write a concise Vietnamese explanation in `explanation_vi`."
        )
        user_prompt = (
            f"<<<{source_label}>>>\n{source_text}\n<<<END_{source_label}>>>\n\n"
            f"INCORRECT QUESTIONS TO EXPLAIN:\n{items_block}\n"
        )

        raw_response = await invoke_llm_json(
            self.provider,
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            schema=WrongAnswerExplanationsResponse,
            thinking_budget=self.thinking_budget,
            temperature=0.1,
        )
        assert isinstance(raw_response, WrongAnswerExplanationsResponse)

        norm_source = _norm(source_text)
        dropped_quotes = 0
        explanations_by_qid: dict[str, WrongAnswerExplanation] = {}

        for item in raw_response.explanations:
            quote = item.passage_quote.strip()
            if quote and _norm(quote) not in norm_source:
                dropped_quotes += 1
                item = item.model_copy(update={"passage_quote": ""})
            explanations_by_qid[item.question_id] = item

        usage = self.provider.get_usage_stats()
        return ObjectiveExplanationResult(
            explanations_by_qid=explanations_by_qid,
            dropped_hallucinated_quotes=dropped_quotes,
            model_version=usage.actual_model_version or self.provider.model_version,
            token_usage=usage,
        )
