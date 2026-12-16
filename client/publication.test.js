import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizePublication, canPublish } from './src/utils/publication.js'

test('publication receipt overrides a stale approval', () => {
  for (const proof of [{ytReplyId:'receipt'}, {publishedAt:'2026-12-15'}]) {
    const stale = { status: 'approved', ...proof }
    assert.equal(normalizePublication(stale).status, 'published')
    assert.equal(canPublish(stale), false)
  }
})

test('only eligible drafts can be published', () => {
  assert.equal(canPublish({status:'approved'}), true)
  assert.equal(canPublish({status:'approved',publishStartedAt:'2026-12-15'}), false)
  for (const status of ['published','publishing','rejected']) assert.equal(canPublish({status}), false)
})
