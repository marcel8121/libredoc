import { HttpException } from '@nestjs/common';
import { hashPassword } from '../../common/helpers/utils';
import { LoginGuardService } from '../login-guard/login-guard.service';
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

  it('lets unprotected links through', () => {
    expect(code(() => svc.assertAccess([], {}, now))).toBeNull();
    expect(code(() => svc.assertAccess([{ shareId: S1, expiresAt: future, passwordHash: null }], {}, now))).toBeNull();
  });

  it('blocks expired links with 410', () => {
    expect(code(() => svc.assertAccess([{ shareId: S1, expiresAt: past, passwordHash: null }], {}, now))).toEqual({
      status: 410, code: SHARE_EXPIRED, shareId: undefined,
    });
  });

  it('requires the password until the cookie is valid', () => {
    const share = { shareId: S1, expiresAt: null, passwordHash: 'h' };
    expect(code(() => svc.assertAccess([share], {}, now))).toEqual({
      status: 403, code: SHARE_PASSWORD_REQUIRED, shareId: S1,
    });
    const cookie = signUnlock(SECRET, S1, 'h', now.getTime() + 3600_000);
    expect(code(() => svc.assertAccess([share], { [unlockCookieName(S1)]: cookie }, now))).toBeNull();
    const other = signUnlock(SECRET, S2, 'h', now.getTime() + 3600_000);
    expect(code(() => svc.assertAccess([share], { [unlockCookieName(S1)]: other }, now))?.status).toBe(403);
  });

  it('strictest share wins (a subpage with its own share does not bypass the protection of the parent)', () => {
    const parent = { shareId: S1, expiresAt: null, passwordHash: 'h' };
    const child = { shareId: S2, expiresAt: null, passwordHash: null };
    const err = code(() => svc.assertAccess([child, parent], {}, now));
    expect(err?.code).toBe(SHARE_PASSWORD_REQUIRED);
    expect(err?.shareId).toBe(S1);
  });

  it('expired takes precedence over password', () => {
    const shares = [
      { shareId: S1, expiresAt: null, passwordHash: 'h' },
      { shareId: S2, expiresAt: past, passwordHash: null },
    ];
    expect(code(() => svc.assertAccess(shares, {}, now))?.status).toBe(410);
  });

  it('changing the password invalidates the old unlock', () => {
    const cookie = signUnlock(SECRET, S1, 'alt', now.getTime() + 3600_000);
    const share = { shareId: S1, expiresAt: null, passwordHash: 'neu' };
    expect(code(() => svc.assertAccess([share], { [unlockCookieName(S1)]: cookie }, now))?.status).toBe(403);
  });
});

describe('ShareGuardService.unlock', () => {
  const RIGHT = 'correct horse battery';
  let passwordHash: string;
  beforeAll(async () => {
    passwordHash = await hashPassword(RIGHT);
  });

  function build() {
    const down = () => {
      throw new Error('down');
    };
    const guard = new LoginGuardService(
      { getOrThrow: () => ({ multi: down, eval: async () => down() }) } as any,
      {} as any,
    );
    const query: any = {
      select: () => query,
      where: () => query,
      executeTakeFirst: async () => ({ expiresAt: null, passwordHash }),
    };
    const svc = new ShareGuardService(
      { selectFrom: () => query } as any,
      { findById: async () => ({ id: S1, workspaceId: 'w', spaceId: 's' }) } as any,
      {} as any,
      {} as any,
      guard,
      { getAppSecret: () => SECRET, isHttps: () => false } as any,
      { log: jest.fn(), logWithContext: jest.fn() } as any,
    );
    const res = { setCookie: jest.fn() };
    const tryWith = (password: string) =>
      svc.unlock({ id: 'w' } as any, S1, password, { headers: {} } as any, res as any).then(
        () => 200,
        (e: HttpException) => e.getStatus(),
      );
    return { tryWith, res };
  }

  it('checks no more than 30 passwords when they arrive at once', async () => {
    const { tryWith, res } = build();
    const results = await Promise.all(Array.from({ length: 40 }, () => tryWith('wrong')));
    expect(results.filter((r) => r === 403)).toHaveLength(30);
    expect(results.filter((r) => r === 429)).toHaveLength(10);
    expect(await tryWith(RIGHT)).toBe(429);
    expect(res.setCookie).not.toHaveBeenCalled();
  }, 60_000);

  it('does not count visitors who know the password', async () => {
    const { tryWith } = build();
    for (let i = 0; i < 32; i++) expect(await tryWith(RIGHT)).toBe(200);
    expect(await tryWith('wrong')).toBe(403);
  }, 60_000);
});
