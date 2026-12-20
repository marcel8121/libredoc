import * as OTPAuth from 'otpauth';
import {
  buildTotp,
  decryptTotpSecret,
  encryptTotpSecret,
  generateBackupCodes,
  generateTotpSecret,
  hashBackupCode,
  isTotpCode,
  normalizeCode,
  TOTP_PERIOD,
  validateTotp,
} from './mfa.util';
import {
  decryptSecret,
  encryptSecret,
  keyedHash,
} from '../common/secret-crypto';

const APP = 'a-long-test-secret-with-enough-entropy-1234567890';

describe('secret-crypto', () => {
  it('round-trips and uses a random IV', () => {
    const a = encryptSecret('hello', APP, 'p');
    const b = encryptSecret('hello', APP, 'p');
    expect(a).not.toEqual(b);
    expect(decryptSecret(a, APP, 'p')).toBe('hello');
  });

  it('fails with another APP_SECRET, another purpose or tampered data', () => {
    const enc = encryptSecret('hello', APP, 'p');
    expect(() => decryptSecret(enc, APP + 'x', 'p')).toThrow();
    expect(() => decryptSecret(enc, APP, 'other')).toThrow();
    const raw = Buffer.from(enc.slice(4), 'base64');
    raw[raw.length - 1] ^= 1;
    expect(() => decryptSecret('lr1:' + raw.toString('base64'), APP, 'p')).toThrow();
    expect(() => decryptSecret('plain', APP, 'p')).toThrow();
    expect(() => decryptSecret('lr1:AAAA', APP, 'p')).toThrow();
  });

  it('refuses an empty APP_SECRET', () => {
    expect(() => encryptSecret('x', '', 'p')).toThrow();
  });

  it('keyedHash depends on key and purpose', () => {
    expect(keyedHash('v', APP, 'a')).toBe(keyedHash('v', APP, 'a'));
    expect(keyedHash('v', APP, 'a')).not.toBe(keyedHash('v', APP, 'b'));
    expect(keyedHash('v', APP, 'a')).not.toBe(keyedHash('v', APP + '1', 'a'));
  });
});

describe('mfa.util', () => {
  it('stores the TOTP secret encrypted and reads it back', () => {
    const secret = generateTotpSecret();
    const stored = encryptTotpSecret(secret, APP);
    expect(stored).not.toContain(secret);
    expect(decryptTotpSecret(stored, APP)).toBe(secret);
  });

  it('validates the current code and returns its counter', () => {
    const secret = generateTotpSecret();
    const now = Date.now();
    const code = new OTPAuth.TOTP({
      secret: OTPAuth.Secret.fromBase32(secret),
      digits: 6,
      period: TOTP_PERIOD,
      algorithm: 'SHA1',
    }).generate({ timestamp: now });
    expect(validateTotp(secret, code, now)).toBe(
      Math.floor(now / 1000 / TOTP_PERIOD),
    );
    expect(validateTotp(secret, code, now + 5 * 60 * 1000)).toBeNull();
    expect(validateTotp(secret, '000000', now) === null || code === '000000').toBe(true);
  });

  it('uses LibreDoc as issuer', () => {
    expect(buildTotp(generateTotpSecret(), 'a@b.c').toString()).toContain(
      'issuer=LibreDoc',
    );
  });

  it('normalizes and classifies codes', () => {
    expect(normalizeCode(' ABCDE-fghjk ')).toBe('abcdefghjk');
    expect(isTotpCode('123456')).toBe(true);
    expect(isTotpCode('12345')).toBe(false);
    expect(isTotpCode('abcdef')).toBe(false);
  });

  it('generates 10 unique backup codes without ambiguous characters', () => {
    const codes = generateBackupCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[a-hjkmnp-z2-9]{5}-[a-hjkmnp-z2-9]{5}$/);
  });

  it('hashes backup codes case/format-insensitively and keyed', () => {
    expect(hashBackupCode('ABCDE-FGHJK', APP)).toBe(hashBackupCode('abcdefghjk', APP));
    expect(hashBackupCode('abcdefghjk', APP)).not.toBe(hashBackupCode('abcdefghjk', APP + '2'));
  });
});
