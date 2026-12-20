import { LibredocAuditService, isUuid } from './libredoc-audit.service';
import { AuditLogController } from './audit-log.controller';
import { clearRoleCache } from '../roles/role-store';

const UUID = '0197b2c5-1111-7222-8333-444455556666';

function makeDb(opts: { fail?: boolean; userWorkspace?: string } = {}) {
  const inserted: any[] = [];
  const db: any = {
    inserted,
    insertInto: () => ({
      values: (v: any[]) => ({
        execute: async () => {
          if (opts.fail) throw new Error('db down');
          inserted.push(...v);
        },
      }),
    }),
    selectFrom: () => {
      const c: any = {
        select: () => c,
        where: () => c,
        executeTakeFirst: async () =>
          opts.userWorkspace ? { workspaceId: opts.userWorkspace } : undefined,
      };
      return c;
    },
  };
  return db;
}

function build(db: any, ctx?: any) {
  const cls = {
    isActive: () => !!ctx,
    get: () => ctx,
  };
  return new LibredocAuditService(db, cls as any);
}

const payload = (extra: any = {}) =>
  ({
    event: 'page.created',
    resourceType: 'page',
    resourceId: UUID,
    ...extra,
  }) as any;

describe('LibredocAuditService', () => {
  it('writes an entry with actor, ip and user agent from the request context', async () => {
    const db = makeDb();
    const svc = build(db, {
      workspaceId: 'ws-1',
      actorId: 'actor-1',
      actorType: 'user',
      ipAddress: '203.0.113.7',
      userAgent: 'UA/1',
    });
    svc.log(payload());
    await new Promise((r) => setImmediate(r));
    expect(db.inserted).toHaveLength(1);
    expect(db.inserted[0]).toMatchObject({
      workspaceId: 'ws-1',
      actorId: 'actor-1',
      actorType: 'user',
      event: 'page.created',
      resourceId: UUID,
      ipAddress: '203.0.113.7',
      userAgent: 'UA/1',
    });
  });

  it('drops invalid IPs, non-UUID resource ids and over-long user agents', async () => {
    const db = makeDb();
    const svc = build(db, {
      workspaceId: 'ws-1',
      ipAddress: 'not-an-ip',
      userAgent: 'x'.repeat(900),
    });
    svc.log(payload({ resourceId: 'admin', spaceId: 'nope' }));
    await new Promise((r) => setImmediate(r));
    const row = db.inserted[0];
    expect(row.ipAddress).toBeNull();
    expect(row.resourceId).toBeNull();
    expect(row.spaceId).toBeNull();
    expect(row.userAgent).toHaveLength(500);
    expect(row.actorType).toBe('system');
  });

  it('accepts IPv4-mapped IPv6 addresses', async () => {
    const db = makeDb();
    const svc = build(db, { workspaceId: 'ws-1', ipAddress: '::ffff:10.0.0.5' });
    svc.log(payload());
    await new Promise((r) => setImmediate(r));
    expect(db.inserted[0].ipAddress).toBe('::ffff:10.0.0.5');
  });

  it('uses the explicit context (e.g. failed logins) and falls back to request ip', async () => {
    const db = makeDb();
    const svc = build(db, { workspaceId: null, ipAddress: '198.51.100.1', userAgent: 'UA' });
    svc.logWithContext(payload({ event: 'user.login_failed' }), {
      workspaceId: 'ws-9',
      actorId: UUID,
    });
    await new Promise((r) => setImmediate(r));
    expect(db.inserted[0]).toMatchObject({
      workspaceId: 'ws-9',
      actorId: UUID,
      ipAddress: '198.51.100.1',
    });
  });

  it('finds the workspace through the new user when there is no context', async () => {
    const db = makeDb({ userWorkspace: 'ws-from-user' });
    const svc = build(db, undefined);
    svc.log(payload({ resourceType: 'user' }));
    await new Promise((r) => setImmediate(r));
    expect(db.inserted[0].workspaceId).toBe('ws-from-user');
  });

  it('writes nothing when the workspace cannot be determined', async () => {
    const db = makeDb();
    const svc = build(db, undefined);
    svc.log(payload({ resourceType: 'page' }));
    await new Promise((r) => setImmediate(r));
    expect(db.inserted).toHaveLength(0);
  });

  it('never throws into the caller when the database fails', async () => {
    const db = makeDb({ fail: true });
    const svc = build(db, { workspaceId: 'ws-1' });
    expect(() => svc.log(payload())).not.toThrow();
    await new Promise((r) => setImmediate(r));
  });

  it('batches multiple entries in one insert', async () => {
    const db = makeDb();
    const svc = build(db, { workspaceId: 'ws-1' });
    svc.logBatchWithContext([payload(), payload({ event: 'page.trashed' })], {
      workspaceId: 'ws-1',
    });
    await new Promise((r) => setImmediate(r));
    expect(db.inserted.map((r: any) => r.event)).toEqual([
      'page.created',
      'page.trashed',
    ]);
  });

  it('setActorId changes the actor of the current request only', () => {
    const ctx: any = { workspaceId: 'ws-1', actorId: null };
    build(makeDb(), ctx).setActorId('abc');
    expect(ctx.actorId).toBe('abc');
  });

  it('isUuid is strict', () => {
    expect(isUuid(UUID)).toBe(true);
    expect(isUuid('admin')).toBe(false);
    expect(isUuid(undefined)).toBe(false);
    expect(isUuid(`${UUID}'; drop table audit;--`)).toBe(false);
  });
});

describe('AuditLogController permissions', () => {
  beforeEach(() => clearRoleCache());
  const controller = new AuditLogController({} as any, {} as any, {} as any);
  const mk = (role: string) => ({ id: 'u', role, workspaceId: 'ws-1' }) as any;

  it('only the owner has audit access by default (admin does not, like Docmost)', async () => {
    await expect(controller.list({} as any, mk('admin'))).rejects.toThrow();
    await expect(controller.list({} as any, mk('member'))).rejects.toThrow();
    await expect(controller.events(mk('admin'))).rejects.toThrow();
    await expect(controller.settings(mk('member'))).rejects.toThrow();
    await expect(
      controller.updateSettings({ days: 30 }, mk('admin')),
    ).rejects.toThrow();
  });

  it('rejects invalid dates for the owner', async () => {
    await expect(
      controller.list({ from: 'garbage' } as any, mk('owner')),
    ).rejects.toThrow('Invalid date');
  });
});
