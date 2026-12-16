import asyncio
import unittest
from unittest.mock import patch

from app.main import health_check
from app.services import classify_service as service


class ClassifierTests(unittest.TestCase):
    def test_local_model(self):
        result = service._run_ml_classifier("How do I install this?")
        self.assertEqual(result["intent"], "question")
        self.assertEqual(len(result["intents"]), 5)
        self.assertEqual(asyncio.run(health_check())["classifier"], "ready")

    def test_unavailable(self):
        with patch.object(service, "classifier", None):
            with self.assertRaises(RuntimeError):
                service._run_ml_classifier("Hello")
            self.assertEqual(asyncio.run(health_check()).status_code, 503)
            with patch.object(service.gatekeeper, "check_comment") as gate:
                with self.assertRaises(RuntimeError):
                    asyncio.run(service.classify_comment(None))
                gate.assert_not_called()

    def test_ranking(self):
        scores = [{"label": "neutral", "score": .1}, {"label": "praise", "score": .9}]
        with patch.object(service, "classifier", return_value=scores):
            self.assertEqual(service._run_ml_classifier("Great!")["intent"], "praise")
