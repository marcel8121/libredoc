// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { randomInt } from 'node:crypto';
import * as OTPAuth from 'otpauth';
import {
  decryptSecret,
  encryptSecret,
  keyedHash,
} from '../common/secret-crypto';

export const TOTP_PERIOD = 30;
const TOTP_DIGITS = 6;
const BACKUP_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
export const BACKUP_CODE_COUNT = 10;
const PURPOSE_SECRET = 'mfa-totp';
const PURPOSE_BACKUP = 'mfa-backup';

export const encryptTotpSecret = (secret: string, appSecret: string) =>
  encryptSecret(secret, appSecret, PURPOSE_SECRET);

export const decryptTotpSecret = (stored: string, appSecret: string) =>
  decryptSecret(stored, appSecret, PURPOSE_SECRET);

export function generateTotpSecret(): string {
  return new OTPAuth.Secret({ size: 20 }).base32;
}

export function buildTotp(secret: string, label = '', issuer = 'LibreDoc') {
  return new OTPAuth.TOTP({
    issuer,
    label,
    algorithm: 'SHA1',
    digits: TOTP_DIGITS,
    period: TOTP_PERIOD,
    secret: OTPAuth.Secret.fromBase32(secret),
  });
}

export function validateTotp(
  secret: string,
  token: string,
  now = Date.now(),
): number | null {
  const delta = buildTotp(secret).validate({
    token,
    timestamp: now,
    window: 1,
  });
  if (delta === null) return null;
  return Math.floor(now / 1000 / TOTP_PERIOD) + delta;
}

export function normalizeCode(code: string): string {
  return (code ?? '').replace(/[\s-]/g, '').toLowerCase();
}

export function isTotpCode(code: string): boolean {
  return /^\d{6}$/.test(code);
}

export function hashBackupCode(code: string, appSecret: string): string {
  return keyedHash(normalizeCode(code), appSecret, PURPOSE_BACKUP);
}

export function generateBackupCodes(count = BACKUP_CODE_COUNT): string[] {
  const part = () =>
    Array.from(
      { length: 5 },
      () => BACKUP_ALPHABET[randomInt(BACKUP_ALPHABET.length)],
    ).join('');
  return Array.from({ length: count }, () => `${part()}-${part()}`);
}
