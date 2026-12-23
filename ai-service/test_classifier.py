import json
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from fastapi import HTTPException

from app.api.v1.classify import classify
from app.main import health_check, settings
from app.schemas.comment import CommentIn
from app.services import classify_service as service


def _make_llm_response(payload: object) -> SimpleNamespace:
    content = payload if isinstance(payload, str) else json.dumps(payload)
    choice = SimpleNamespace(message=SimpleNamespace(content=content))
    return SimpleNamespace(choices=[choice])


def _valid_intents_payload(
    question=0.05,
    praise=0.05,
    criticism=0.05,
    neutral=0.05,
    spam=0.05,
) -> dict:
    return {
        "intents": [
            {"label": "question", "confidence": question},
            {"label": "praise", "confidence": praise},
            {"label": "criticism", "confidence": criticism},
            {"label": "neutral", "confidence": neutral},
            {"label": "spam", "confidence": spam},
        ]
    }


class ClassifierTests(unittest.IsolatedAsyncioTestCase):
    async def test_question_classification(self):
        payload = _valid_intents_payload(question=0.92, neutral=0.08)
        mock_client = SimpleNamespace(
            chat=SimpleNamespace(
                completions=SimpleNamespace(
                    create=AsyncMock(return_value=_make_llm_response(payload))
                )
            )
        )
        comment = CommentIn(comment_id="c1", text="How do I install this package?")
        with patch.object(service, "classifier_client", mock_client), patch.object(
            service.gatekeeper, "check_comment", AsyncMock(return_value=(False, None))
        ):
            result = await service.classify_comment(comment)

        self.assertEqual(result["intent"], "question")
        self.assertEqual(result["confidence"], 0.92)
        self.assertFalse(result["is_spam"])
        self.assertEqual(result["spam_score"], 0.0)
        self.assertEqual(result["routing"], "generate")
        self.assertTrue(result["is_english"])
        self.assertEqual(len(result["intents"]), 5)

    async def test_praise_classification(self):
        payload = _valid_intents_payload(praise=0.88, neutral=0.12)
        mock_client = SimpleNamespace(
            chat=SimpleNamespace(
                completions=SimpleNamespace(
                    create=AsyncMock(return_value=_make_llm_response(payload))
                )
            )
        )
        comment = CommentIn(comment_id="c2", text="This tutorial is super helpful, thank you!")
        with patch.object(service, "classifier_client", mock_client), patch.object(
            service.gatekeeper, "check_comment", AsyncMock(return_value=(False, None))
        ):
            result = await service.classify_comment(comment)

        self.assertEqual(result["intent"], "praise")
        self.assertEqual(result["confidence"], 0.88)
        self.assertFalse(result["is_spam"])
        self.assertEqual(result["routing"], "generate")

    async def test_spam_classification_and_routing(self):
        payload = _valid_intents_payload(spam=0.65, neutral=0.35)
        mock_client = SimpleNamespace(
            chat=SimpleNamespace(
                completions=SimpleNamespace(
                    create=AsyncMock(return_value=_make_llm_response(payload))
                )
            )
        )
        comment = CommentIn(comment_id="c3", text="Check out my special offer today")
        with patch.object(service, "classifier_client", mock_client), patch.object(
            service.gatekeeper, "check_comment", AsyncMock(return_value=(False, None))
        ):
            result = await service.classify_comment(comment)

        self.assertEqual(result["intent"], "spam")
        self.assertTrue(result["is_spam"])
        self.assertEqual(result["spam_score"], 0.8)  # max(0.8, 0.65)
        self.assertEqual(result["routing"], "discard")

    async def test_intent_ranking(self):
        payload = _valid_intents_payload(
            question=0.20,
            praise=0.75,
            criticism=0.01,
            neutral=0.03,
            spam=0.01,
        )
        mock_client = SimpleNamespace(
            chat=SimpleNamespace(
                completions=SimpleNamespace(
                    create=AsyncMock(return_value=_make_llm_response(payload))
                )
            )
        )
        with patch.object(service, "classifier_client", mock_client):
            result = await service._run_llm_classifier("Great explanation!")

        self.assertEqual(result["intent"], "praise")
        confidences = [item["confidence"] for item in result["intents"]]
        self.assertEqual(confidences, sorted(confidences, reverse=True))

    async def test_missing_groq_api_key(self):
        with patch.object(service, "classifier_client", None), patch.object(
            settings, "GROQ_API_KEY", ""
        ):
            health = await health_check()
            self.assertEqual(health.status_code, 503)

            with patch.object(service.gatekeeper, "check_comment") as gate:
                with self.assertRaises(RuntimeError):
                    await service.classify_comment(CommentIn(comment_id="c4", text="Hello"))
                gate.assert_not_called()

    async def test_groq_timeout(self):
        mock_client = SimpleNamespace(
            chat=SimpleNamespace(
                completions=SimpleNamespace(
                    create=AsyncMock(side_effect=TimeoutError("Request timed out"))
                )
            )
        )
        comment = CommentIn(comment_id="c5", text="Why does this happen?")
        with patch.object(service, "classifier_client", mock_client), patch.object(
            service.gatekeeper, "check_comment", AsyncMock(return_value=(False, None))
        ), patch.object(service, "logger"):
            with self.assertRaises(HTTPException) as caught:
                await classify(comment)
            self.assertEqual(caught.exception.status_code, 503)

    async def test_provider_api_error(self):
        mock_client = SimpleNamespace(
            chat=SimpleNamespace(
                completions=SimpleNamespace(
                    create=AsyncMock(side_effect=Exception("Groq 500 error"))
                )
            )
        )
        comment = CommentIn(comment_id="c6", text="Nice video!")
        with patch.object(service, "classifier_client", mock_client), patch.object(
            service.gatekeeper, "check_comment", AsyncMock(return_value=(False, None))
        ), patch.object(service, "logger"):
            with self.assertRaises(HTTPException) as caught:
                await classify(comment)
            self.assertEqual(caught.exception.status_code, 503)

    async def test_malformed_json(self):
        mock_client = SimpleNamespace(
            chat=SimpleNamespace(
                completions=SimpleNamespace(
                    create=AsyncMock(return_value=_make_llm_response("{not valid json"))
                )
            )
        )
        with patch.object(service, "classifier_client", mock_client), patch.object(
            service, "logger"
        ):
            with self.assertRaises(RuntimeError):
                await service._run_llm_classifier("Hello world")

    async def test_missing_intent_labels(self):
        incomplete = {
            "intents": [
                {"label": "question", "confidence": 0.9},
                {"label": "praise", "confidence": 0.1},
            ]
        }
        mock_client = SimpleNamespace(
            chat=SimpleNamespace(
                completions=SimpleNamespace(
                    create=AsyncMock(return_value=_make_llm_response(incomplete))
                )
            )
        )
        with patch.object(service, "classifier_client", mock_client), patch.object(
            service, "logger"
        ):
            with self.assertRaises(RuntimeError):
                await service._run_llm_classifier("Hello world")

    async def test_duplicate_intent_labels(self):
        duplicated = {
            "intents": [
                {"label": "question", "confidence": 0.5},
                {"label": "question", "confidence": 0.2},
                {"label": "praise", "confidence": 0.1},
                {"label": "criticism", "confidence": 0.1},
                {"label": "neutral", "confidence": 0.1},
            ]
        }
        mock_client = SimpleNamespace(
            chat=SimpleNamespace(
                completions=SimpleNamespace(
                    create=AsyncMock(return_value=_make_llm_response(duplicated))
                )
            )
        )
        with patch.object(service, "classifier_client", mock_client), patch.object(
            service, "logger"
        ):
            with self.assertRaises(RuntimeError):
                await service._run_llm_classifier("Hello world")

    async def test_invalid_confidence_values(self):
        for bad_conf in (1.5, -0.1, True, "high"):
            payload = _valid_intents_payload(question=bad_conf)
            mock_client = SimpleNamespace(
                chat=SimpleNamespace(
                    completions=SimpleNamespace(
                        create=AsyncMock(return_value=_make_llm_response(payload))
                    )
                )
            )
            with patch.object(service, "classifier_client", mock_client), patch.object(
                service, "logger"
            ):
                with self.assertRaises(RuntimeError):
                    await service._run_llm_classifier("Hello world")

    async def test_non_english_skips_llm(self):
        mock_client = SimpleNamespace(
            chat=SimpleNamespace(
                completions=SimpleNamespace(create=AsyncMock())
            )
        )
        comment = CommentIn(comment_id="c7", text="Hola amigo, excelente video muchas gracias")
        with patch.object(service, "classifier_client", mock_client), patch.object(
            service.gatekeeper, "check_comment", AsyncMock(return_value=(False, None))
        ):
            result = await service.classify_comment(comment)

        mock_client.chat.completions.create.assert_not_called()
        self.assertFalse(result["is_english"])
        self.assertEqual(result["intents"], [])
        self.assertEqual(result["intent"], "neutral")
        self.assertEqual(result["routing"], "generate")

    async def test_spam_gatekeeper_rejects_before_groq(self):
        mock_client = SimpleNamespace(
            chat=SimpleNamespace(
                completions=SimpleNamespace(create=AsyncMock())
            )
        )
        comment = CommentIn(
            comment_id="c8",
            video_id="vid1",
            text="Visit https://spam-link.example now for free bitcoin",
        )
        with patch.object(service, "classifier_client", mock_client), patch.object(
            service.gatekeeper, "_is_recent_duplicate", AsyncMock(return_value=False)
        ):
            result = await service.classify_comment(comment)

        mock_client.chat.completions.create.assert_not_called()
        self.assertEqual(result["intent"], "spam")
        self.assertTrue(result["is_spam"])
        self.assertEqual(result["spam_score"], 1.0)
        self.assertEqual(result["routing"], "discard")
