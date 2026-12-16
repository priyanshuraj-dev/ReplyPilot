import unittest
from unittest.mock import AsyncMock, patch
from app.services.spam_gatekeeper import SpamGatekeeper


class SpamTests(unittest.IsolatedAsyncioTestCase):
    async def test_distinguish_retry_from_duplicate(self):
        gate = SpamGatekeeper()
        redis = AsyncMock()
        redis.set.side_effect = [True, False, False]
        redis.get.return_value = "original"
        with patch.object(gate, "_get_redis", return_value=redis):
            self.assertFalse(await gate._is_recent_duplicate("video", "hello", "original"))
            self.assertFalse(await gate._is_recent_duplicate("video", "hello", "original"))
            self.assertTrue(await gate._is_recent_duplicate("video", "hello", "another"))
