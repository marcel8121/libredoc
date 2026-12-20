import { DEFAULT_IDLE_MINUTES, MIN_IDLE_MINUTES, idleTimeoutMinutes, isIdleExpired } from './session-policy';

const env = (v?: string) => ({ SESSION_IDLE_TIMEOUT_MINUTES: v }) as any;

describe('Leerlauf-Zeitlimit', () => {
  it('Standard ist 8 Stunden', () => {
    expect(idleTimeoutMinutes(env())).toBe(DEFAULT_IDLE_MINUTES);
    expect(idleTimeoutMinutes(env(''))).toBe(480);
    expect(idleTimeoutMinutes(env('abc'))).toBe(480);
    expect(idleTimeoutMinutes(env('-5'))).toBe(480);
  });

  it('0 schaltet es aus, kleine Werte werden auf 30 Minuten angehoben', () => {
    expect(idleTimeoutMinutes(env('0'))).toBe(0);
    expect(idleTimeoutMinutes(env('5'))).toBe(MIN_IDLE_MINUTES);
    expect(idleTimeoutMinutes(env('120'))).toBe(120);
  });
});

describe('isIdleExpired', () => {
  const now = Date.parse('2026-12-14T12:00:00Z');
  const ago = (min: number) => new Date(now - min * 60_000);

  it('abgelaufen nach Ueberschreiten', () => {
    expect(isIdleExpired({ lastActiveAt: ago(481) }, now, 480)).toBe(true);
    expect(isIdleExpired({ lastActiveAt: ago(479) }, now, 480)).toBe(false);
  });

  it('nimmt ohne letzte Aktivitaet den Beginn der Sitzung', () => {
    expect(isIdleExpired({ lastActiveAt: null, createdAt: ago(600) }, now, 480)).toBe(true);
    expect(isIdleExpired({ createdAt: ago(10) }, now, 480)).toBe(false);
  });

  it('sperrt niemanden aus, wenn Angaben fehlen oder das Limit aus ist', () => {
    expect(isIdleExpired({}, now, 480)).toBe(false);
    expect(isIdleExpired({ lastActiveAt: 'kaputt' }, now, 480)).toBe(false);
    expect(isIdleExpired({ lastActiveAt: ago(99999) }, now, 0)).toBe(false);
  });
});
