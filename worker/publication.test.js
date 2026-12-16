import test from 'node:test';
import assert from 'node:assert/strict';
import { claimPublication, releasePublication } from './utils/publication.js';

function model(fields = {}) {
  const doc = { _id: 'a', status: 'publishing', ...fields };
  function update(filter, changes) {
    if (!Object.entries(filter).every(([key, value]) =>
      value === null ? doc[key] == null : doc[key] === value)) return null;
    Object.assign(doc, changes.$set);
    for (const key of Object.keys(changes.$unset || {})) delete doc[key];
    return { ...doc };
  }
  return { findOneAndUpdate: update, updateOne: update };
}

test('only one concurrent claim succeeds', async () => {
  const db = model();
  const claims = await Promise.all(Array.from({ length: 10 }, () => claimPublication(db, 'a')));
  assert.equal(claims.filter(Boolean).length, 1);
});

test('published, rejected and checkpointed replies cannot be claimed', async () => {
  for (const fields of [{ status: 'published' }, { status: 'rejected' }, { ytReplyId: 'yt' }]) {
    assert.equal(await claimPublication(model(fields), 'a'), null);
  }
});

test('pre-insert failure allows retries only until attempts run out', async () => {
  const db = model();
  await releasePublication(db, await claimPublication(db, 'a'), true);
  const second = await claimPublication(db, 'a');
  assert.ok(second);
  await releasePublication(db, second, false);
  assert.equal(await claimPublication(db, 'a'), null);
});
