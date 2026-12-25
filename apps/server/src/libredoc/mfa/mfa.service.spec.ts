import * as OTPAuth from 'otpauth';
import { MfaService, MAX_FAILED_ATTEMPTS } from './mfa.service';
import {
  encryptTotpSecret,
  generateTotpSecret,
  hashBackupCode,
  TOTP_PERIOD,
} from './mfa.util';
import { clearRoleCache, setWorkspaceRoles } from '../roles/role-store';

const APP = 'a-long-test-secret-with-enough-entropy-1234567890';
const WS = 'ws-1';

function codeFor(secret: string, at = Date.now()) {
  return new OTPAuth.TOTP({
    secret: OTPAuth.Secret.fromBase32(secret),
    digits: 6,
    period: TOTP_PERIOD,
    algorithm: 'SHA1',
  }).generate({ timestamp: at });
}

function makeAttempts() {
  const counts = new Map<string, number>();
  const takeAttempt = async (key: string, max: number) => {
    counts.set(key, (counts.get(key) ?? 0) + 1);
    return counts.get(key) <= max;
  };
  return {
    takeAttempt,
    claimOnce: (key: string) => takeAttempt(key, 1),
    clearAttempts: async (key: string) => void counts.delete(key),
  };
}

function makeDb(row: any, listRows: any[] = []) {
  const calls: any = { updates: [], deletes: 0 };
  const chain = (kind: string) => {
    const c: any = {
      select: () => c,
      innerJoin: () => c,
      set: (v: any) => ((c.values = v), c),
      where: () => c,
      executeTakeFirst: async () => {
        if (kind === 'select') return row;
        if (kind === 'update') {
          calls.updates.push(c.values);
          return { numUpdatedRows: row?.__updatable === false ? 0n : 1n };
        }
        calls.deletes++;
        return { numDeletedRows: row ? 1n : 0n };
      },
      execute: async () => {
        if (kind === 'select') return listRows;
        if (kind === 'update') calls.updates.push(c.values);
        if (kind === 'delete') calls.deletes++;
        return [];
      },
    };
    return c;
  };
  return {
    calls,
    selectFrom: () => chain('select'),
    updateTable: () => chain('update'),
    deleteFrom: () => chain('delete'),
    insertInto: () => ({ values: () => ({ onConflict: () => ({ execute: async () => [] }) }) }),
  };
}

function build(row: any, opts: { actor?: any; target?: any; canManage?: boolean; listRows?: any[] } = {}) {
  const db = makeDb(row, opts.listRows);
  const audit = { log: jest.fn(), logWithContext: jest.fn(), setActorId: jest.fn() };
  const userRepo = {
    findById: jest.fn().mockResolvedValue(opts.target),
  };
  const ability = {
    createForUser: () => ({ cannot: () => opts.canManage === false }),
  };
  const loginGuard = {
    ...makeAttempts(),
    lockedError: () => new Error('locked'),
    assertNotLocked: jest.fn(),
    registerFailure: jest.fn().mockResolvedValue({ failures: 1, justLocked: false }),
    registerSuccess: jest.fn(),
  };
  const sessionAdmin = { revokeSessionsOf: jest.fn() };
  const service = new MfaService(
    db as any,
    userRepo as any,
    {} as any,
    {} as any,
    { getAppSecret: () => APP } as any,
    ability as any,
    audit as any,
    loginGuard as any,
    sessionAdmin as any,
  );
  return { service, sessionAdmin, db, audit, loginGuard };
}

const user = { id: 'u1', workspaceId: WS, role: 'member', email: 'a@b.c' } as any;
const workspace = { id: WS, enforceMfa: false, name: 'WS' } as any;

describe('MfaService', () => {
  beforeEach(() => clearRoleCache());

  describe('verifyCode via disable()', () => {
    it('accepts a valid TOTP code once and rejects its reuse', async () => {
      const secret = generateTotpSecret();
      const row = {
        id: 'r',
        userId: 'u1',
        secret: encryptTotpSecret(secret, APP),
        isEnabled: true,
        backupCodes: [],
      };
      const { service } = build(row);
      const code = codeFor(secret);
      await expect(service.disable(user, workspace, code)).resolves.toBeUndefined();
      await expect(service.disable(user, workspace, code)).rejects.toThrow(
        'Invalid verification code',
      );
    });

    it('audits a wrong second factor without storing the entered code', async () => {
      const row = {
        id: 'r',
        userId: 'u1',
        secret: encryptTotpSecret(generateTotpSecret(), APP),
        isEnabled: true,
        backupCodes: [],
      };
      const { service, audit } = build(row);
      await expect(service.disable(user, workspace, '654321')).rejects.toThrow();
      const [payload, ctx] = audit.logWithContext.mock.calls[0];
      expect(payload.event).toBe('user.login_failed');
      expect(payload.metadata).toEqual({ reason: 'wrong_second_factor' });
      expect(JSON.stringify(payload)).not.toContain('654321');
      expect(ctx.workspaceId).toBe(WS);
    });

    it('locks the account after too many wrong codes, even for a right one', async () => {
      const secret = generateTotpSecret();
      const row = {
        id: 'r',
        userId: 'u1',
        secret: encryptTotpSecret(secret, APP),
        isEnabled: true,
        backupCodes: [],
      };
      const { service } = build(row);
      for (let i = 0; i < MAX_FAILED_ATTEMPTS; i++) {
        await expect(service.disable(user, workspace, '000000')).rejects.toThrow();
      }
      await expect(
        service.disable(user, workspace, codeFor(secret)),
      ).rejects.toThrow(/Too many failed attempts/);
    });

    it('does not let parallel requests share one attempt', async () => {
      const row = {
        id: 'r',
        userId: 'u1',
        secret: encryptTotpSecret(generateTotpSecret(), APP),
        isEnabled: true,
        backupCodes: [],
      };
      const { service } = build(row);
      const results = await Promise.allSettled(
        Array.from({ length: 40 }, () => service.disable(user, workspace, '000000')),
      );
      const checked = results.filter((r: any) => /Invalid/.test(r.reason?.message));
      expect(checked).toHaveLength(MAX_FAILED_ATTEMPTS);
    });

    it('accepts a code only once when it is sent twice at the same time', async () => {
      const secret = generateTotpSecret();
      const row = {
        id: 'r',
        userId: 'u1',
        secret: encryptTotpSecret(secret, APP),
        isEnabled: true,
        backupCodes: [],
      };
      const { service } = build(row);
      const code = codeFor(secret);
      const results = await Promise.allSettled([
        service.disable(user, workspace, code),
        service.disable(user, workspace, code),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    });

    it('accepts a backup code and removes it', async () => {
      const secret = generateTotpSecret();
      const backup = 'abcde-fghjk';
      const row = {
        id: 'r',
        userId: 'u1',
        secret: encryptTotpSecret(secret, APP),
        isEnabled: true,
        backupCodes: [hashBackupCode(backup, APP)],
      };
      const { service, db } = build(row);
      await expect(service.disable(user, workspace, backup)).resolves.toBeUndefined();
      expect(db.calls.deletes).toBe(1);
    });

    it('rejects a backup code that was already consumed concurrently', async () => {
      const backup = 'abcde-fghjk';
      const row: any = {
        id: 'r',
        userId: 'u1',
        secret: encryptTotpSecret(generateTotpSecret(), APP),
        isEnabled: true,
        backupCodes: [hashBackupCode(backup, APP)],
        __updatable: false,
      };
      const { service } = build(row);
      await expect(service.disable(user, workspace, backup)).rejects.toThrow(
        'Invalid verification code',
      );
    });

    it('rejects an unknown backup code', async () => {
      const row = {
        id: 'r',
        userId: 'u1',
        secret: encryptTotpSecret(generateTotpSecret(), APP),
        isEnabled: true,
        backupCodes: [hashBackupCode('abcde-fghjk', APP)],
      };
      const { service } = build(row);
      await expect(service.disable(user, workspace, 'zzzzz-zzzzz')).rejects.toThrow(
        'Invalid verification code',
      );
    });
  });

  describe('disable()', () => {
    it('is not allowed when the workspace enforces 2FA', async () => {
      const { service } = build({ id: 'r', isEnabled: true, secret: 'x' });
      await expect(
        service.disable(user, { ...workspace, enforceMfa: true }, '123456'),
      ).rejects.toThrow(/required in this workspace/);
    });

    it('fails when 2FA is not enabled', async () => {
      const { service } = build({ id: 'r', isEnabled: false });
      await expect(service.disable(user, workspace, '123456')).rejects.toThrow(
        /not enabled/,
      );
    });
  });

  describe('enable()', () => {
    it('requires setup first and a valid 6-digit code', async () => {
      const { service: s1 } = build(undefined);
      await expect(s1.enable(user, workspace, '123456')).rejects.toThrow(
        /start the setup/,
      );
      const secret = generateTotpSecret();
      const row = { id: 'r', secret: encryptTotpSecret(secret, APP), isEnabled: false };
      const { service } = build(row);
      await expect(service.enable(user, workspace, 'abc')).rejects.toThrow(
        'Invalid verification code',
      );
    });

    it('enables with a valid code and returns 10 backup codes', async () => {
      const secret = generateTotpSecret();
      const row = { id: 'r', secret: encryptTotpSecret(secret, APP), isEnabled: false };
      const { service, db, audit } = build(row);
      const codes = await service.enable(user, workspace, codeFor(secret));
      expect(codes).toHaveLength(10);
      expect(db.calls.updates[0].isEnabled).toBe(true);
      expect(db.calls.updates[0].backupCodes).toHaveLength(10);
      for (const c of codes) {
        expect(db.calls.updates[0].backupCodes).not.toContain(c);
      }
      expect(audit.log).toHaveBeenCalled();
    });
  });

  describe('resetForUser()', () => {
    const owner = { id: 'o', workspaceId: WS, role: 'owner' } as any;
    const admin = { id: 'a', workspaceId: WS, role: 'admin' } as any;

    it('needs the permission to manage members', async () => {
      const { service } = build({ id: 'r' }, { canManage: false, target: user });
      await expect(service.resetForUser(user, workspace, 'u1')).rejects.toThrow();
    });

    it('lets an admin reset a member', async () => {
      const { service, db } = build(
        { id: 'r' },
        { target: { id: 't', workspaceId: WS, role: 'member' } },
      );
      await service.resetForUser(admin, workspace, 't');
      expect(db.calls.deletes).toBe(1);
    });

    it('ends the sessions of the person whose 2FA was reset (BSI ORP.4)', async () => {
      const { service, sessionAdmin } = build(
        { id: 'r' },
        { target: { id: 't', workspaceId: WS, role: 'member' } },
      );
      await service.resetForUser(admin, workspace, 't');
      expect(sessionAdmin.revokeSessionsOf).toHaveBeenCalledWith('t', WS);
    });

    it('does not let an admin reset an owner or another admin', async () => {
      for (const role of ['owner', 'admin']) {
        const { service, db } = build(
          { id: 'r' },
          { target: { id: 't', workspaceId: WS, role } },
        );
        await expect(service.resetForUser(admin, workspace, 't')).rejects.toThrow(
          /equal to or above/,
        );
        expect(db.calls.deletes).toBe(0);
      }
    });

    it('respects custom role ranks (a role below admin cannot reset an admin)', async () => {
      setWorkspaceRoles(WS, [
        { key: 'mod', name: 'Mod', description: null, position: 500, permissions: ['members'], isSystem: false },
      ]);
      const mod = { id: 'm', workspaceId: WS, role: 'mod' } as any;
      const { service } = build(
        { id: 'r' },
        { target: { id: 't', workspaceId: WS, role: 'admin' } },
      );
      await expect(service.resetForUser(mod, workspace, 't')).rejects.toThrow();
    });

    it('lets the owner reset anyone', async () => {
      const { service, db } = build(
        { id: 'r' },
        { target: { id: 't', workspaceId: WS, role: 'admin' } },
      );
      await service.resetForUser(owner, workspace, 't');
      expect(db.calls.deletes).toBe(1);
    });

    it('404 for unknown users', async () => {
      const { service } = build({ id: 'r' }, { target: undefined });
      await expect(service.resetForUser(owner, workspace, 'x')).rejects.toThrow(
        /not found/i,
      );
    });
  });

  describe('listEnabledUserIds()', () => {
    const rows = [
      { userId: 'owner1', role: 'owner' },
      { userId: 'admin1', role: 'admin' },
      { userId: 'member1', role: 'member' },
      { userId: 'me', role: 'member' },
    ];

    it('shows only people below the own rank, plus oneself', async () => {
      const admin = { id: 'a', workspaceId: WS, role: 'admin' } as any;
      const { service } = build({ id: 'r' }, { listRows: rows });
      const res = await service.listEnabledUserIds(admin, workspace);
      expect(res.userIds.sort()).toEqual(['me', 'member1']);
    });

    it('lets the owner see everyone', async () => {
      const owner = { id: 'o', workspaceId: WS, role: 'owner' } as any;
      const { service } = build({ id: 'r' }, { listRows: rows });
      expect((await service.listEnabledUserIds(owner, workspace)).userIds).toHaveLength(4);
    });

    it('includes the actors own status even if equal rank', async () => {
      const admin = { id: 'admin1', workspaceId: WS, role: 'admin' } as any;
      const { service } = build({ id: 'r' }, { listRows: rows });
      expect((await service.listEnabledUserIds(admin, workspace)).userIds).toContain('admin1');
    });

    it('is forbidden without the members permission', async () => {
      const { service } = build({ id: 'r' }, { listRows: rows, canManage: false });
      await expect(service.listEnabledUserIds(user, workspace)).rejects.toThrow();
    });
  });
});
