import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from fastapi import HTTPException
from app.api.v1.generate import generate
from app.schemas.reply import ReplyRequest
from app.services import generate as service


class GenerationTests(unittest.IsolatedAsyncioTestCase):
    request = ReplyRequest(comment_id="fixture", comment_text="Nice work!")

    async def test_missing_provider(self):
        with patch.object(service, "client", None):
            with self.assertRaises(HTTPException) as caught:
                await generate(self.request)
            self.assertEqual(caught.exception.status_code, 503)

    async def test_provider_failure_is_not_a_draft(self):
        with patch.object(service, "client") as client, patch.object(service, "logger"):
            client.chat.completions.create = AsyncMock(side_effect=TimeoutError())
            with self.assertRaises(HTTPException) as caught:
                await generate(self.request)
            self.assertEqual(caught.exception.status_code, 503)

    async def test_generated_text(self):
        choice = SimpleNamespace(message=SimpleNamespace(content="  Thank you!  "))
        with patch.object(service, "client") as client:
            client.chat.completions.create = AsyncMock(return_value=SimpleNamespace(choices=[choice]))
            self.assertEqual((await generate(self.request)).reply_text, "Thank you!")
