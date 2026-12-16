import crypto from 'node:crypto';

// Match the API's base64 encoding of IV, authentication tag and ciphertext.
export function decryptRefreshToken(value, secret) {
  const packed = Buffer.from(value, 'base64');
  if (packed.length <= 32) throw new Error('Invalid stored refresh token');
  const key = crypto.createHash('sha256').update(secret).digest();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, packed.subarray(0, 16));
  decipher.setAuthTag(packed.subarray(16, 32));
  return Buffer.concat([decipher.update(packed.subarray(32)), decipher.final()]).toString('utf8');
}
