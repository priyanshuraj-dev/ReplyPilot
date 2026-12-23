"""
app/services/classify_service.py

Full classification pipeline:
  1. SpamGatekeeper (4-layer fast filter)
  2. Language detection
  3. Groq LLM intent classification (English only)
  4. Routing decision
"""

import json
import math
import os
from typing import Literal

from openai import AsyncOpenAI
from pydantic import BaseModel, Field, ValidationError, field_validator

from app.core.config import get_settings
from app.core.logging import get_logger
from app.schemas.comment import CommentIn
from app.services.language_detector import detect_language
from app.services.spam_gatekeeper import gatekeeper

settings = get_settings()
logger = get_logger(__name__)

ALLOWED_INTENTS = ("spam", "praise", "criticism", "neutral", "question")
REQUIRED_INTENT_SET = frozenset(ALLOWED_INTENTS)
CLASSIFIER_TIMEOUT_SECONDS = 15.0

_groq_key = (
    getattr(settings, "GROQ_API_KEY", "")
    or os.getenv("GROQ_API_KEY", "")
).strip("\"'")

CLASSIFIER_MODEL_NAME = (
    getattr(settings, "CLASSIFIER_MODEL_NAME", "")
    or os.getenv("CLASSIFIER_MODEL_NAME", "openai/gpt-oss-20b")
).strip("\"'")

classifier_client: AsyncOpenAI | None = (
    AsyncOpenAI(
        base_url="https://api.groq.com/openai/v1",
        api_key=_groq_key,
        timeout=CLASSIFIER_TIMEOUT_SECONDS,
    )
    if _groq_key
    else None
)

if classifier_client:
    logger.info("Configured Groq classifier client", model=CLASSIFIER_MODEL_NAME)
else:
    logger.warning("GROQ_API_KEY is not configured; intent classification unavailable")

_CLASSIFIER_SYSTEM_PROMPT = (
    "You are a YouTube comment intent classifier. "
    "Classify the comment across exactly these 5 labels: "
    "question, praise, criticism, neutral, spam.\n"
    "Return ONLY a JSON object with a single key \"intents\" containing a list of 5 objects, "
    "one for each label, with \"label\" and \"confidence\" (a number from 0.0 to 1.0).\n"
    "Example:\n"
    "{\n"
    "  \"intents\": [\n"
    "    {\"label\": \"question\", \"confidence\": 0.92},\n"
    "    {\"label\": \"praise\", \"confidence\": 0.08},\n"
    "    {\"label\": \"criticism\", \"confidence\": 0.00},\n"
    "    {\"label\": \"neutral\", \"confidence\": 0.00},\n"
    "    {\"label\": \"spam\", \"confidence\": 0.00}\n"
    "  ]\n"
    "}\n"
    "Rules:\n"
    "- Include all 5 labels exactly once (no missing, extra, or duplicate labels).\n"
    "- Each confidence must be a finite number between 0.0 and 1.0."
)


class _LLMIntentItem(BaseModel):
    label: Literal["spam", "praise", "criticism", "neutral", "question"]
    confidence: float = Field(..., ge=0.0, le=1.0)

    @field_validator("label", mode="before")
    @classmethod
    def _normalize_label(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip().lower()
        return value

    @field_validator("confidence", mode="before")
    @classmethod
    def _reject_bool_and_non_finite(cls, value: object) -> object:
        if isinstance(value, bool):
            raise ValueError("confidence must be a number, not bool")
        num = float(value)  # raises TypeError/ValueError on invalid values
        if not math.isfinite(num):
            raise ValueError("confidence must be finite")
        return num


class _LLMClassificationResponse(BaseModel):
    intents: list[_LLMIntentItem]

    @field_validator("intents")
    @classmethod
    def _validate_exact_five_labels(cls, items: list[_LLMIntentItem]) -> list[_LLMIntentItem]:
        labels = [item.label for item in items]
        if len(labels) != len(set(labels)):
            raise ValueError("Duplicate intent labels in classifier response")
        label_set = set(labels)
        missing = REQUIRED_INTENT_SET - label_set
        if missing:
            raise ValueError(f"Missing intent labels in classifier response: {sorted(missing)}")
        return items


def _parse_and_validate_intents(raw_content: str) -> dict:
    """Parse JSON from the LLM and validate all 5 labels and confidence bounds."""
    if not raw_content or not raw_content.strip():
        raise ValueError("Empty classifier response from Groq")

    try:
        payload = json.loads(raw_content)
    except json.JSONDecodeError as exc:
        raise ValueError(f"Malformed JSON in classifier response: {exc}") from exc

    try:
        validated = _LLMClassificationResponse.model_validate(payload)
    except ValidationError as exc:
        raise ValueError(f"Invalid classifier response schema: {exc}") from exc

    intents = [
        {"label": item.label, "confidence": round(float(item.confidence), 4)}
        for item in validated.intents
    ]
    intents.sort(key=lambda x: x["confidence"], reverse=True)
    primary = intents[0]

    return {
        "intent": primary["label"],
        "confidence": primary["confidence"],
        "intents": intents,
    }


async def _run_llm_classifier(text: str) -> dict:
    """Run Groq LLM classification and return validated intent scores."""
    if classifier_client is None:
        raise RuntimeError("Classifier unavailable: Configure GROQ_API_KEY")

    try:
        response = await classifier_client.chat.completions.create(
            model=CLASSIFIER_MODEL_NAME,
            messages=[
                {"role": "system", "content": _CLASSIFIER_SYSTEM_PROMPT},
                {"role": "user", "content": f"Classify this YouTube comment:\n\n{text}"},
            ],
            temperature=0,
            max_tokens=500,
            response_format={"type": "json_object"},
            timeout=CLASSIFIER_TIMEOUT_SECONDS,
        )
    except Exception as exc:
        logger.error("Groq classification request failed", error=str(exc), exc_info=True)
        raise RuntimeError("Classifier provider failed") from exc

    raw_content = (
        response.choices[0].message.content
        if response.choices and response.choices[0].message
        else ""
    ) or ""

    try:
        return _parse_and_validate_intents(raw_content)
    except ValueError as exc:
        logger.error("Invalid Groq classification output", error=str(exc))
        raise RuntimeError(f"Invalid classifier output: {exc}") from exc


def _determine_routing(intent: str, is_spam: bool) -> str:
    """Decide the next step for the comment."""
    if is_spam:
        return "discard"
    return "generate"


async def classify_comment(comment: CommentIn) -> dict:
    """
    Full classification pipeline.

    1. SpamGatekeeper: fast structural/pattern checks + Redis dedup
    2. Language detection via langdetect
    3. Groq LLM classification (English only)
    4. Routing decision

    For non-English comments:
      - Skip LLM classification
      - Return routing="generate" with is_english=False
      - The generate endpoint will handle RAG + anti-spam prompt
    """
    # Avoid registering a failed request in Redis as a duplicate on retry.
    if classifier_client is None:
        raise RuntimeError("Classifier unavailable: Configure GROQ_API_KEY")

    video_id = comment.video_id or ""

    # ── Step 1: Spam Gatekeeper ──────────────────────────────────────────────
    gate_spam, gate_reason = await gatekeeper.check_comment(video_id, comment.text, comment.comment_id)

    if gate_spam:
        logger.info(
            "Spam caught by gatekeeper",
            comment_id=comment.comment_id,
            reason=gate_reason,
        )
        return {
            "comment_id": comment.comment_id,
            "intent": "spam",
            "confidence": 1.0,
            "intents": [{"label": "spam", "confidence": 1.0}],
            "is_spam": True,
            "spam_score": 1.0,
            "routing": "discard",
            "language": None,
            "is_english": None,
        }

    # ── Step 2: Language Detection ───────────────────────────────────────────
    language, is_english = detect_language(comment.text)

    # ── Step 3: LLM Classification (English only) ────────────────────────────
    if not is_english:
        logger.info(
            "Non-English comment, skipping LLM classification",
            comment_id=comment.comment_id,
            language=language,
        )
        return {
            "comment_id": comment.comment_id,
            "intent": "neutral",
            "confidence": 0.0,
            "intents": [],
            "is_spam": False,
            "spam_score": 0.0,
            "routing": "generate",
            "language": language,
            "is_english": False,
        }

    # English comment → run Groq LLM classifier
    intent_data = await _run_llm_classifier(comment.text)
    intent = intent_data["intent"]
    intents = intent_data["intents"]

    if intent == "spam":
        is_spam = True
        spam_score = max(0.8, intent_data["confidence"])
    else:
        is_spam = False
        spam_score = 0.0

    routing = _determine_routing(intent, is_spam)

    logger.info(
        "Classification complete",
        comment_id=comment.comment_id,
        intent=intent,
        confidence=intent_data["confidence"],
        is_spam=is_spam,
        routing=routing,
        language=language,
    )

    return {
        "comment_id": comment.comment_id,
        "intent": intent,
        "confidence": intent_data["confidence"],
        "intents": intents,
        "is_spam": is_spam,
        "spam_score": spam_score,
        "routing": routing,
        "language": language,
        "is_english": True,
    }
