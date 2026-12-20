import {
  assertDefaultPasswordPolicy,
  checkPassword,
  DEFAULT_PASSWORD_POLICY,
  normalizePolicy,
} from './password-policy';

const strict = {
  minLength: 12,
  requireNumber: true,
  requireMixedCase: true,
  requireSymbol: true,
};

describe('password policy', () => {
  describe('normalizePolicy', () => {
    it('uses the default (12) for missing or broken values', () => {
      expect(normalizePolicy(null)).toEqual(DEFAULT_PASSWORD_POLICY);
      expect(normalizePolicy({ minLength: 'abc' }).minLength).toBe(12);
      expect(normalizePolicy({ minLength: undefined }).minLength).toBe(12);
    });

    it('clamps the length to 8..64', () => {
      expect(normalizePolicy({ minLength: 3 }).minLength).toBe(8);
      expect(normalizePolicy({ minLength: 999 }).minLength).toBe(64);
      expect(normalizePolicy({ minLength: 15.9 }).minLength).toBe(15);
    });

    it('only accepts real booleans for the switches', () => {
      const p = normalizePolicy({ requireNumber: 'true', requireSymbol: 1 });
      expect(p.requireNumber).toBe(false);
      expect(p.requireSymbol).toBe(false);
      expect(normalizePolicy({ requireNumber: true }).requireNumber).toBe(true);
    });
  });

  describe('checkPassword', () => {
    it('rejects too short passwords', () => {
      expect(checkPassword('Abcdefg1!', DEFAULT_PASSWORD_POLICY)).toMatch(
        /at least 12/,
      );
      expect(checkPassword('', DEFAULT_PASSWORD_POLICY)).toMatch(/at least/);
      expect(checkPassword(undefined as any, DEFAULT_PASSWORD_POLICY)).toMatch(
        /at least/,
      );
    });

    it('accepts a long password without further rules', () => {
      expect(checkPassword('a'.repeat(12), DEFAULT_PASSWORD_POLICY)).toBeNull();
    });

    it('requires a number, mixed case and a symbol when enabled', () => {
      expect(checkPassword('Abcdefghijkl!', strict)).toMatch(/number/);
      expect(checkPassword('abcdefghijk1!', strict)).toMatch(/upper and lower/);
      expect(checkPassword('ABCDEFGHIJK1!', strict)).toMatch(/upper and lower/);
      expect(checkPassword('Abcdefghijk12', strict)).toMatch(/special/);
      expect(checkPassword('Abcdefghijk1!', strict)).toBeNull();
    });

    it('handles umlauts as letters, not as symbols', () => {
      expect(checkPassword('Äbcdefghijk1ö', strict)).toMatch(/special/);
      expect(checkPassword('Äbcdefghijk1ö!', strict)).toBeNull();
    });
  });

  describe('assertDefaultPasswordPolicy', () => {
    it('throws for weak and passes for long passwords', () => {
      expect(() => assertDefaultPasswordPolicy('short')).toThrow();
      expect(() => assertDefaultPasswordPolicy('long-enough-password')).not.toThrow();
    });
  });
});
