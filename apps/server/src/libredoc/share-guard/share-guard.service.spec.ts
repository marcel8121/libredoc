import { HttpException } from '@nestjs/common';
import { ShareGuardService } from './share-guard.service';
import { SHARE_EXPIRED, SHARE_PASSWORD_REQUIRED, signUnlock, unlockCookieName } from './share-guard.util';

const SECRET = 'a'.repeat(40);
const mk = () =>
  new ShareGuardService(
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    { getAppSecret: () => SECRET, isHttps: () => false } as any,
    { log: jest.fn(), logWithContext: jest.fn() } as any,
  );

const S1 = '11111111-1111-4111-8111-111111111111';
const S2 = '22222222-2222-4222-8222-222222222222';
const now = new Date('2026-12-14T10:00:00Z');
const future = new Date('2026-12-15T10:00:00Z');
const past = new Date('2026-12-13T10:00:00Z');

function code(fn: () => void): { status: number; code?: string; shareId?: string } | null {
  try {
    fn();
    return null;
  } catch (e) {
    const h = e as HttpException;
    const body: any = h.getResponse();
    return { status: h.getStatus(), code: body.code, shareId: body.shareId };
  }
}

describe('ShareGuardService.assertAccess', () => {
  const svc = mk();

  it('laesst ungeschuetzte Links durch', () => {
    expect(code(() => svc.assertAccess([], {}, now))).toBeNull();
    expect(code(() => svc.assertAccess([{ shareId: S1, expiresAt: future, passwordHash: null }], {}, now))).toBeNull();
  });

  it('sperrt abgelaufene Links mit 410', () => {
    expect(code(() => svc.assertAccess([{ shareId: S1, expiresAt: past, passwordHash: null }], {}, now))).toEqual({
      status: 410, code: SHARE_EXPIRED, shareId: undefined,
    });
  });

  it('verlangt das Passwort, bis das Cookie stimmt', () => {
    const share = { shareId: S1, expiresAt: null, passwordHash: 'h' };
    expect(code(() => svc.assertAccess([share], {}, now))).toEqual({
      status: 403, code: SHARE_PASSWORD_REQUIRED, shareId: S1,
    });
    const cookie = signUnlock(SECRET, S1, 'h', now.getTime() + 3600_000);
    expect(code(() => svc.assertAccess([share], { [unlockCookieName(S1)]: cookie }, now))).toBeNull();
    // Cookie einer anderen Freigabe hilft nicht
    const other = signUnlock(SECRET, S2, 'h', now.getTime() + 3600_000);
    expect(code(() => svc.assertAccess([share], { [unlockCookieName(S1)]: other }, now))?.status).toBe(403);
  });

  it('strengste Freigabe gewinnt (Unterseite mit eigener Freigabe umgeht den Schutz der uebergeordneten nicht)', () => {
    const parent = { shareId: S1, expiresAt: null, passwordHash: 'h' };
    const child = { shareId: S2, expiresAt: null, passwordHash: null };
    const err = code(() => svc.assertAccess([child, parent], {}, now));
    expect(err?.code).toBe(SHARE_PASSWORD_REQUIRED);
    expect(err?.shareId).toBe(S1);
  });

  it('abgelaufen hat Vorrang vor Passwort', () => {
    const shares = [
      { shareId: S1, expiresAt: null, passwordHash: 'h' },
      { shareId: S2, expiresAt: past, passwordHash: null },
    ];
    expect(code(() => svc.assertAccess(shares, {}, now))?.status).toBe(410);
  });

  it('Passwortwechsel macht alte Freischaltung ungueltig', () => {
    const cookie = signUnlock(SECRET, S1, 'alt', now.getTime() + 3600_000);
    const share = { shareId: S1, expiresAt: null, passwordHash: 'neu' };
    expect(code(() => svc.assertAccess([share], { [unlockCookieName(S1)]: cookie }, now))?.status).toBe(403);
  });
});
