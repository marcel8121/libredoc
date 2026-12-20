import {
  PASSWORD_MAX_BYTES,
  UNLOCK_HOURS,
  checkPasswordStrength,
  matchGuardTarget,
  parseExpiry,
  signUnlock,
  unlockExpiry,
  verifyUnlock,
} from './share-guard.util';

const SECRET = 'a'.repeat(40);
const SHARE = '11111111-1111-4111-8111-111111111111';

describe('Freischalt-Cookie', () => {
  const now = 1_700_000_000_000;
  const exp = now + 3_600_000;

  it('akzeptiert ein frisch signiertes Cookie', () => {
    const c = signUnlock(SECRET, SHARE, 'hash1', exp);
    expect(verifyUnlock(SECRET, SHARE, 'hash1', c, now)).toBe(true);
  });

  it('lehnt abgelaufene Cookies ab', () => {
    const c = signUnlock(SECRET, SHARE, 'hash1', exp);
    expect(verifyUnlock(SECRET, SHARE, 'hash1', c, exp + 1)).toBe(false);
  });

  it('wird mit neuem Passwort-Hash ungueltig', () => {
    const c = signUnlock(SECRET, SHARE, 'hash1', exp);
    expect(verifyUnlock(SECRET, SHARE, 'hash2', c, now)).toBe(false);
  });

  it('gilt nur fuer die eigene Freigabe und mit demselben Geheimnis', () => {
    const c = signUnlock(SECRET, SHARE, 'hash1', exp);
    expect(verifyUnlock(SECRET, '22222222-2222-4222-8222-222222222222', 'hash1', c, now)).toBe(false);
    expect(verifyUnlock('b'.repeat(40), SHARE, 'hash1', c, now)).toBe(false);
  });

  it('lehnt manipuliertes Ablaufdatum und Muell ab', () => {
    const c = signUnlock(SECRET, SHARE, 'hash1', exp);
    const forged = `${exp + 10_000_000}.${c.split('.')[1]}`;
    expect(verifyUnlock(SECRET, SHARE, 'hash1', forged, now)).toBe(false);
    for (const bad of [undefined, null, '', '.', 'abc', `${exp}.`, 42, 'x'.repeat(500)]) {
      expect(verifyUnlock(SECRET, SHARE, 'hash1', bad as any, now)).toBe(false);
    }
  });

  it('Freischaltung endet spaetestens mit dem Ablauf des Links', () => {
    expect(unlockExpiry(now)).toBe(now + UNLOCK_HOURS * 3_600_000);
    expect(unlockExpiry(now, new Date(now + 1000))).toBe(now + 1000);
    expect(unlockExpiry(now, new Date(now + 99 * 3_600_000))).toBe(now + UNLOCK_HOURS * 3_600_000);
  });
});

describe('parseExpiry', () => {
  const now = new Date('2026-12-14T10:00:00Z');

  it('nimmt ein zukuenftiges Datum', () => {
    expect(parseExpiry('2026-12-20T10:00:00Z', now, 0).toISOString()).toBe('2026-12-20T10:00:00.000Z');
  });

  it('lehnt Vergangenheit, Muell und zu fernes Datum ab', () => {
    expect(() => parseExpiry('2026-12-14T09:00:00Z', now, 0)).toThrow('future');
    expect(() => parseExpiry('2026-12-14T10:00:30Z', now, 0)).toThrow('future');
    expect(() => parseExpiry('morgen', now, 0)).toThrow('invalid');
    expect(() => parseExpiry('2027-12-14T10:00:00Z', now, 30)).toThrow('too far');
    expect(parseExpiry('2027-01-10T10:00:00Z', now, 30)).toBeInstanceOf(Date);
  });
});

describe('Passwort', () => {
  it('verlangt 8 Zeichen und hoechstens 72 Byte', () => {
    expect(checkPasswordStrength('kurz')).toContain('at least 8');
    expect(checkPasswordStrength('langgenug')).toBeNull();
    expect(checkPasswordStrength('ä'.repeat(PASSWORD_MAX_BYTES))).toContain('too long');
    expect(checkPasswordStrength('a'.repeat(PASSWORD_MAX_BYTES))).toBeNull();
  });
});

describe('matchGuardTarget', () => {
  it('erkennt die oeffentlichen Endpunkte', () => {
    expect(matchGuardTarget('POST', '/api/shares/page-info', { pageId: 'p1' })).toEqual({
      kind: 'page', pageId: 'p1', shareId: undefined,
    });
    expect(matchGuardTarget('POST', '/api/shares/tree', { shareId: 's' })).toEqual({ kind: 'share', shareId: 's' });
    expect(matchGuardTarget('POST', '/api/shares/info/', { shareId: 's' })).toEqual({ kind: 'share', shareId: 's' });
    expect(matchGuardTarget('POST', '/api/search/share-search', { shareId: 's' })).toEqual({ kind: 'share', shareId: 's' });
    expect(matchGuardTarget('POST', '/api/shares/transclusion/lookup', { shareId: 's' })).toEqual({
      kind: 'share', shareId: 's', filterReferences: true,
    });
    expect(matchGuardTarget('GET', '/api/files/public/abc/bild.png?jwt=x', {})).toEqual({ kind: 'file', fileId: 'abc' });
    expect(matchGuardTarget('HEAD', '/api/files/public/abc/bild.png', {})).toEqual({ kind: 'file', fileId: 'abc' });
  });

  it('ignoriert alles andere', () => {
    expect(matchGuardTarget('POST', '/api/shares/create', {})).toBeNull();
    expect(matchGuardTarget('POST', '/api/shares', {})).toBeNull();
    expect(matchGuardTarget('GET', '/api/files/abc/bild.png', {})).toBeNull();
    expect(matchGuardTarget('GET', '/api/shares/info', { shareId: 's' })).toBeNull();
    expect(matchGuardTarget('POST', '/api/shares/tree', {})).toBeNull();
  });
});
