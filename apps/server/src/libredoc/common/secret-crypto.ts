// LibreDoc (AGPL-3.0).
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
} from 'node:crypto';

const PREFIX = 'lr1:';
const SALT = Buffer.from('libredoc:secret-crypto:v1');

function deriveKey(appSecret: string, purpose: string): Buffer {
  if (!appSecret) throw new Error('APP_SECRET is not set');
  return Buffer.from(hkdfSync('sha256', appSecret, SALT, `key:${purpose}`, 32));
}

export function encryptSecret(
  plaintext: string,
  appSecret: string,
  purpose: string,
): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv(
    'aes-256-gcm',
    deriveKey(appSecret, purpose),
    iv,
  );
  cipher.setAAD(Buffer.from(purpose));
  const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return (
    PREFIX + Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64')
  );
}

export function decryptSecret(
  stored: string,
  appSecret: string,
  purpose: string,
): string {
  if (typeof stored !== 'string' || !stored.startsWith(PREFIX)) {
    throw new Error('Unsupported secret format');
  }
  const raw = Buffer.from(stored.slice(PREFIX.length), 'base64');
  if (raw.length < 29) throw new Error('Secret is too short');
  const decipher = createDecipheriv(
    'aes-256-gcm',
    deriveKey(appSecret, purpose),
    raw.subarray(0, 12),
  );
  decipher.setAAD(Buffer.from(purpose));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([
    decipher.update(raw.subarray(28)),
    decipher.final(),
  ]).toString('utf8');
}

export function keyedHash(
  value: string,
  appSecret: string,
  purpose: string,
): string {
  return createHmac('sha256', deriveKey(appSecret, `hmac:${purpose}`))
    .update(value)
    .digest('hex');
}
