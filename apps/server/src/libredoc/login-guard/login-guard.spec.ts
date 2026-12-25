import { HttpException } from '@nestjs/common';
import { LoginGuardService } from './login-guard.service';
import { LoginGuardController } from './login-guard.controller';
import {
  lockIdFor,
  loginFailKey,
  loginIpLimit,
  loginLockAttempts,
  loginLockMinutes,
  normalizeLoginIdentifier,
} from './login-limits';
import { clearRoleCache } from '../roles/role-store';

const APP = 'a-long-test-secret-with-enough-entropy-1234567890';

function fakeRedis() {
  const store = new Map<string, number>();
  const ttl = new Map<string, number>();
  const r: any = {
    store,
    get: async (k: string) => (store.has(k) ? String(store.get(k)) : null),
    del: async (k: string) => void store.delete(k),
    pttl: async (k: string) => ttl.get(k) ?? -1,
    eval: async (_script: string, _n: number, k: string) =>
      store.has(k) ? (store.set(k, store.get(k) - 1), store.get(k)) : 0,
    multi: () => {
      const results: any[] = [];
      const m: any = {
        set: (k: string, v: number, _px: string, ms: number) => {
          if (!store.has(k)) {
            store.set(k, v);
            ttl.set(k, ms);
          }
          results.push([null, 'OK']);
          return m;
        },
        incr: (k: string) => (store.set(k, (store.get(k) ?? 0) + 1), results.push([null, store.get(k)]), m),
        pexpire: (k: string, ms: number) => (ttl.set(k, ms), results.push([null, 1]), m),
        exec: async () => results,
      };
      return m;
    },
    scan: async (_c: string, _m: string, pattern: string) => {
      const prefix = pattern.replace(/\\/g, '').replace(/\*$/, '');
      return ['0', [...store.keys()].filter((k) => k.startsWith(prefix))];
    },
  };
  return r;
}

function build(users: any[] = []) {
  const redis = fakeRedis();
  const db: any = {
    selectFrom: () => {
      const c: any = {
        select: () => c,
        where: () => c,
        execute: async () => users,
        executeTakeFirst: async () => users[0],
      };
      return c;
    },
  };
  const svc = new LoginGuardService({ getOrThrow: () => redis } as any, db);
  return { svc, redis, db };
}

describe('login-limits', () => {
  const OLD = { ...process.env };
  afterEach(() => {
    process.env = { ...OLD };
  });

  it('has safe defaults and reads env lazily with clamping', () => {
    expect(loginIpLimit()).toBe(60);
    expect(loginLockAttempts()).toBe(10);
    expect(loginLockMinutes()).toBe(15);
    process.env.LOGIN_IP_LIMIT = '5';
    process.env.LOGIN_LOCK_ATTEMPTS = '0';
    process.env.LOGIN_LOCK_MINUTES = '99999';
    expect(loginIpLimit()).toBe(5);
    expect(loginLockAttempts()).toBe(0);
    expect(loginLockMinutes()).toBe(24 * 60);
    process.env.LOGIN_IP_LIMIT = 'abc';
    expect(loginIpLimit()).toBe(60);
  });

  it('counts known accounts by id and unknown ones by keyed hash (no plaintext)', () => {
    expect(lockIdFor({ id: 'u1' }, 'A@B.C', APP)).toBe('u1');
    const a = lockIdFor(null, ' Secret-Password-1 ', APP);
    expect(a.startsWith('h:')).toBe(true);
    expect(a).not.toContain('secret');
    expect(a).toBe(lockIdFor(undefined, 'secret-password-1', APP));
    expect(a).not.toBe(lockIdFor(null, 'secret-password-1', APP + 'x'));
    expect(loginFailKey('ws', a)).toBe(`libredoc:login:fail:ws:${a}`);
    expect(normalizeLoginIdentifier(undefined)).toBe('');
  });
});

describe('LoginGuardService', () => {
  const OLD = { ...process.env };
  afterEach(() => {
    process.env = { ...OLD };
  });

  it('locks after the configured number of failures and reports the moment it locks', async () => {
    process.env.LOGIN_LOCK_ATTEMPTS = '3';
    const { svc } = build();
    expect((await svc.registerFailure('ws', 'u1')).justLocked).toBe(false);
    expect((await svc.registerFailure('ws', 'u1')).justLocked).toBe(false);
    expect((await svc.registerFailure('ws', 'u1')).justLocked).toBe(true);
    expect((await svc.registerFailure('ws', 'u1')).justLocked).toBe(false);
    await expect(svc.assertNotLocked('ws', 'u1')).rejects.toBeInstanceOf(HttpException);
    await expect(svc.assertNotLocked('ws', 'u2')).resolves.toBeUndefined();
    await expect(svc.assertNotLocked('other-ws', 'u1')).resolves.toBeUndefined();
  });

  it('a success clears the counter', async () => {
    process.env.LOGIN_LOCK_ATTEMPTS = '2';
    const { svc } = build();
    await svc.registerFailure('ws', 'u1');
    await svc.registerSuccess('ws', 'u1');
    await svc.registerFailure('ws', 'u1');
    await expect(svc.assertNotLocked('ws', 'u1')).resolves.toBeUndefined();
  });

  it('is disabled with LOGIN_LOCK_ATTEMPTS=0', async () => {
    process.env.LOGIN_LOCK_ATTEMPTS = '0';
    const { svc, redis } = build();
    for (let i = 0; i < 50; i++) await svc.registerFailure('ws', 'u1');
    expect(redis.store.size).toBe(0);
    await expect(svc.assertNotLocked('ws', 'u1')).resolves.toBeUndefined();
  });

  it('hands out a fixed number of attempts, with and without Redis', async () => {
    const down = new LoginGuardService(
      { getOrThrow: () => ({ multi: () => { throw new Error('down'); }, del: async () => 0 }) } as any,
      {} as any,
    );
    const { svc: counted } = build();
    for (const svc of [down, counted]) {
      const taken = await Promise.all(Array.from({ length: 10 }, () => svc.takeAttempt('k', 3, 1000)));
      expect(taken.filter(Boolean).length).toBeLessThanOrEqual(3);
      await svc.clearAttempts('k');
      expect(await svc.claimOnce('k', 1000)).toBe(true);
      expect(await svc.claimOnce('k', 1000)).toBe(false);
    }
  });

  it('takes back one attempt without forgetting earlier failures', async () => {
    const down = new LoginGuardService(
      { getOrThrow: () => ({ multi: () => { throw new Error('down'); }, eval: async () => { throw new Error('down'); } }) } as any,
      {} as any,
    );
    const { svc: up, redis } = build();
    for (const svc of [down, up]) {
      await svc.takeAttempt('k', 2, 1000);
      for (let i = 0; i < 5; i++) {
        expect(await svc.takeAttempt('k', 2, 1000)).toBe(true);
        await svc.returnAttempt('k');
      }
      expect(await svc.takeAttempt('k', 2, 1000)).toBe(true);
      expect(await svc.takeAttempt('k', 2, 1000)).toBe(false);
    }
    await up.returnAttempt('gone');
    expect(redis.store.has('gone')).toBe(false);
  });

  it('does not block logins when Redis is down', async () => {
    const svc = new LoginGuardService(
      { getOrThrow: () => ({ get: async () => { throw new Error('down'); } }) } as any,
      {} as any,
    );
    await expect(svc.assertNotLocked('ws', 'u1')).resolves.toBeUndefined();
  });

  it('still locks accounts when Redis is down', async () => {
    process.env.LOGIN_LOCK_ATTEMPTS = '3';
    const down = () => {
      throw new Error('down');
    };
    const redis = { get: async () => down(), multi: down, del: async () => down() };
    const svc = new LoginGuardService({ getOrThrow: () => redis } as any, {} as any);
    for (let i = 0; i < 3; i++) await svc.registerFailure('ws', 'u1');
    await expect(svc.assertNotLocked('ws', 'u1')).rejects.toThrow();
    await expect(svc.assertNotLocked('ws', 'u2')).resolves.toBeUndefined();
    await svc.registerSuccess('ws', 'u1');
    await expect(svc.assertNotLocked('ws', 'u1')).resolves.toBeUndefined();
  });

  it('lists only known accounts, never hashed unknown identifiers', async () => {
    process.env.LOGIN_LOCK_ATTEMPTS = '2';
    const { svc } = build([{ id: 'u1', name: 'Ada', email: 'a@b.c', role: 'member' }]);
    await svc.registerFailure('ws', 'u1');
    await svc.registerFailure('ws', 'u1');
    await svc.registerFailure('ws', 'h:deadbeef');
    const list = await svc.listLocked('ws');
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ userId: 'u1', failures: 2, locked: true });
  });
});

describe('LoginGuardController', () => {
  beforeEach(() => clearRoleCache());
  const mk = (id: string, role: string) => ({ id, role, workspaceId: 'ws' }) as any;
  const audit = { log: jest.fn() };

  function ctl(locked: any[], target?: any) {
    const guard: any = {
      listLocked: async () => locked,
      limits: () => ({}),
      unlock: jest.fn(),
    };
    const db: any = {
      selectFrom: () => {
        const c: any = { select: () => c, where: () => c, executeTakeFirst: async () => target };
        return c;
      },
    };
    return { c: new LoginGuardController(guard, db, audit as any), guard };
  }

  it('needs the members permission', async () => {
    const { c } = ctl([]);
    await expect(c.status(mk('m', 'member'))).rejects.toThrow();
    await expect(c.unlock(mk('m', 'member'), { userId: 'x' } as any)).rejects.toThrow();
  });

  it('shows only accounts below the own rank plus the own one', async () => {
    const locked = [
      { userId: 'owner1', role: 'owner' },
      { userId: 'admin1', role: 'admin' },
      { userId: 'mem1', role: 'member' },
      { userId: 'me', role: 'admin' },
    ];
    const { c } = ctl(locked);
    const res = await c.status(mk('me', 'admin'));
    expect(res.accounts.map((a: any) => a.userId).sort()).toEqual(['me', 'mem1']);
  });

  it('refuses to unlock equal or higher ranks, allows lower and writes an audit entry', async () => {
    const { c, guard } = ctl([], { id: 't', role: 'admin', workspaceId: 'ws' });
    await expect(c.unlock(mk('a', 'admin'), { userId: 't' } as any)).rejects.toThrow(/equal to or above/);
    expect(guard.unlock).not.toHaveBeenCalled();

    const low = ctl([], { id: 't2', role: 'member', workspaceId: 'ws' });
    await low.c.unlock(mk('a', 'admin'), { userId: 't2' } as any);
    expect(low.guard.unlock).toHaveBeenCalledWith('ws', 't2');
    expect(audit.log).toHaveBeenCalled();
  });

  it('404 for users of another workspace', async () => {
    const { c } = ctl([], undefined);
    await expect(c.unlock(mk('o', 'owner'), { userId: 'x' } as any)).rejects.toThrow(/not found/i);
  });
});
