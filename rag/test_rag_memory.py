import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import numpy as np
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.main import app
from app.pipeline.chunking.models import Chunk, ChunkBatch
from app.pipeline.embedding.bge_embedder import BGEEmbedder


class RAGMemoryConfigTests(unittest.TestCase):
    def setUp(self):
        BGEEmbedder._instance = None
        BGEEmbedder._model = None

    def tearDown(self):
        BGEEmbedder._instance = None
        BGEEmbedder._model = None

    def test_memory_optimized_defaults(self):
        settings = get_settings()
        self.assertFalse(settings.BGE_PRELOAD)
        self.assertEqual(settings.BGE_BATCH_SIZE, 1)
        self.assertEqual(settings.BGE_MAX_SEQUENCE_LENGTH, 256)
        self.assertEqual(settings.BGE_MODEL_NAME, "BAAI/bge-base-en-v1.5")
        self.assertEqual(settings.BGE_DEVICE, "cpu")
        self.assertEqual(settings.PINECONE_DIMENSION, 768)
        self.assertTrue(settings.BGE_NORMALIZE_EMBEDDINGS)

    def test_load_model_sets_max_seq_length_and_singleton(self):
        fake_model = MagicMock()
        fake_model.encode.return_value = np.zeros((1, 768), dtype=np.float32)

        with patch("sentence_transformers.SentenceTransformer", return_value=fake_model) as ctor:
            e1 = BGEEmbedder()
            e2 = BGEEmbedder()
            self.assertIs(e1, e2)
            self.assertEqual(e1.dimension, 768)

            m1 = e1._load_model()
            m2 = e2._load_model()
            self.assertIs(m1, fake_model)
            self.assertIs(m2, fake_model)
            ctor.assert_called_once_with("BAAI/bge-base-en-v1.5", device="cpu")
            self.assertEqual(fake_model.max_seq_length, 256)
            fake_model.encode.assert_called_once_with(
                ["test"],
                normalize_embeddings=True,
                batch_size=1,
            )

    def test_embed_chunks_uses_configured_batch_size(self):
        fake_model = MagicMock()
        fake_model.encode.side_effect = [
            np.zeros((1, 768), dtype=np.float32),  # _load_model validation
            np.ones((1, 768), dtype=np.float32),   # chunk 1
            np.ones((1, 768), dtype=np.float32),   # chunk 2
        ]

        chunks = [
            Chunk(
                chunk_id="v1_0",
                video_id="v1",
                chunk_index=0,
                start_time_seconds=0.0,
                end_time_seconds=30.0,
                chunk_window_seconds=60,
                raw_text="First chunk text",
                text_for_embedding="First chunk text",
            ),
            Chunk(
                chunk_id="v1_1",
                video_id="v1",
                chunk_index=1,
                start_time_seconds=30.0,
                end_time_seconds=60.0,
                chunk_window_seconds=60,
                raw_text="Second chunk text",
                text_for_embedding="Second chunk text",
            ),
        ]
        batch = ChunkBatch(
            video_id="v1",
            chunks=chunks,
            total_chunks=2,
            total_duration_seconds=60.0,
        )

        with patch("sentence_transformers.SentenceTransformer", return_value=fake_model):
            embedder = BGEEmbedder()
            result = embedder.embed_chunks(batch)

        self.assertEqual(result.total_embedded, 2)
        self.assertEqual(len(result.results), 2)
        self.assertEqual(result.results[0].dimension, 768)
        # 1 init call + 2 chunk calls with batch_size=1
        self.assertEqual(fake_model.encode.call_count, 3)
        for call in fake_model.encode.call_args_list[1:]:
            self.assertEqual(call.kwargs["batch_size"], 1)

    def test_health_and_lazy_load_with_preload_false(self):
        fake_redis = SimpleNamespace(ping=AsyncMock(), aclose=AsyncMock())
        with patch("redis.asyncio.from_url", return_value=fake_redis), patch.object(
            BGEEmbedder, "_load_model"
        ) as load_mock:
            with TestClient(app) as client:
                resp = client.get("/health")
                self.assertEqual(resp.status_code, 200)
                self.assertEqual(resp.json()["status"], "ok")
            load_mock.assert_not_called()
            self.assertIsNone(BGEEmbedder._model)
