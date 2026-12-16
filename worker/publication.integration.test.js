import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import Reply from './models/Reply.models.js';
import { claimPublication, releasePublication } from './utils/publication.js';

test('MongoDB serializes concurrent publication claims', {
  skip: process.env.TEST_LOCAL_MONGO !== '1',
}, async () => {
  await mongoose.connect('mongodb://127.0.0.1:27027/replypilot_publication_test', {
    serverSelectionTimeoutMS: 3000,
  });
  const id = new mongoose.Types.ObjectId();
  try {
    await Reply.create({
      _id: id, commentId: new mongoose.Types.ObjectId(), ytCommentId: String(id),
      generatedText: 'Example', status: 'publishing',
    });
    const claims = await Promise.all(Array.from({ length: 20 }, () => claimPublication(Reply, id)));
    const winners = claims.filter(Boolean);
    assert.equal(winners.length, 1);
    await releasePublication(Reply, winners[0], true);
    const retry = await claimPublication(Reply, id);
    assert.ok(retry);
    retry.status = 'published';
    retry.ytReplyId = String(id);
    await retry.save();
    assert.equal(await claimPublication(Reply, id), null);
  } finally {
    await Reply.deleteOne({ _id: id });
    await mongoose.disconnect();
  }
});
