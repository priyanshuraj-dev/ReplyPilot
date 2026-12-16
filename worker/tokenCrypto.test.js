import test from 'node:test';
import assert from 'node:assert/strict';
import { decryptRefreshToken } from './utils/tokenCrypto.js';

test('worker reads tokens in the API storage format and rejects wrong keys', async () => {
  process.env.TOKEN_ENCRYPTION_KEY = 'test-only-'.repeat(5);
  for (const name of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI', 'REDIS_URL', 'REDIS_BULL_PREFIX', 'MONGODB_URI']) {
    process.env[name] = 'test-only';
  }
  process.env.SESSION_SECRET = 'test-only-'.repeat(5);
  const { encrypt } = await import('../server/src/utils/crypto.js');
  const packed = encrypt('sample');
  assert.equal(decryptRefreshToken(packed, process.env.TOKEN_ENCRYPTION_KEY), 'sample');
  assert.throws(() => decryptRefreshToken(packed, 'wrong'));
});
