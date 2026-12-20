import { ApiKeyService, scopesFor, isApiRestricted, MAX_API_KEY_DAYS } from './api-key.service';
import { clearRoleCache } from '../roles/role-store';

const WS = 'ws-1';
const day = 24 * 3600 * 1000;
const iso = (ms: number) => new Date(Date.now() + ms).toISOString();

function build(opts: { key?: any; creator?: any; workspace?: any; user?: any } = {}) {
  const inserted: any[] = [];
  const updates: any[] = [];
  const db: any = {
    inserted,
    updates,
    selectFrom: (t: string) => {
      const c: any = {
        selectAll: () => c,
        select: () => c,
        where: () => c,
        orderBy: () => c,
        limit: () => c,
        execute: async () => [],
        executeTakeFirst: async () => (t === 'users' ? opts.creator : opts.key),
      };
      return c;
    },
    insertInto: () => {
      const c: any = {
        values: (v: any) => (inserted.push(v), c),
        returning: () => c,
        executeTakeFirst: async () => ({ id: 'k1', ...inserted[inserted.length - 1] }),
      };
      return c;
    },
    updateTable: () => {
      const c: any = {
        set: (v: any) => (updates.push(v), c),
        where: () => c,
        returning: () => c,
        execute: async () => [],
        executeTakeFirst: async () => ({}),
      };
      return c;
    },
  };
  const audit = { log: jest.fn() };
  const tokens = { generateApiToken: jest.fn().mockResolvedValue('tok') };
  const userRepo = { findById: jest.fn().mockResolvedValue(opts.user) };
  const wsRepo = { findById: jest.fn().mockResolvedValue(opts.workspace ?? { id: WS, settings: {} }) };
  const svc = new ApiKeyService(db, tokens as any, userRepo as any, wsRepo as any, audit as any);
  return { svc, db, audit, tokens };
}

const owner = { id: 'o', role: 'owner', workspaceId: WS } as any;
const member = { id: 'm', role: 'member', workspaceId: WS } as any;
const admin = { id: 'a', role: 'admin', workspaceId: WS } as any;
const workspace = { id: WS, settings: {} } as any;

describe('api keys', () => {
  beforeEach(() => clearRoleCache());

  it('defaults to read-only', () => {
    expect(scopesFor()).toEqual(['read']);
    expect(scopesFor('read')).toEqual(['read']);
    expect(scopesFor('write')).toEqual(['read', 'write']);
  });

  it('restriction flag is read from workspace settings', () => {
    expect(isApiRestricted({ settings: { api: { restrictToAdmins: true } } } as any)).toBe(true);
    expect(isApiRestricted({ settings: {} } as any)).toBe(false);
    expect(isApiRestricted({} as any)).toBe(false);
  });

  describe('create', () => {
    it('stores read-only scopes by default and signs a token with matching lifetime', async () => {
      const { svc, db, tokens, audit } = build();
      const res = await svc.create(member, workspace, { name: ' ci ', expiresAt: iso(30 * day) } as any);
      expect(res.token).toBe('tok');
      expect(db.inserted[0].name).toBe('ci');
      expect(audit.log.mock.calls[0][0].changes.after.scopes).toEqual(['read']);
      const exp = tokens.generateApiToken.mock.calls[0][0].expiresIn;
      expect(exp).toBeGreaterThan(29 * 86400);
      expect(exp).toBeLessThanOrEqual(30 * 86400);
      expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ event: 'api_key.created' }));
    });

    it('requires a future date, not longer than a year, and a valid date', async () => {
      const { svc } = build();
      await expect(svc.create(member, workspace, { name: 'x', expiresAt: iso(-day) } as any)).rejects.toThrow(/future/);
      await expect(svc.create(member, workspace, { name: 'x', expiresAt: iso(10_000) } as any)).rejects.toThrow(/future/);
      await expect(svc.create(member, workspace, { name: 'x', expiresAt: iso(400 * day) } as any)).rejects.toThrow(
        new RegExp(String(MAX_API_KEY_DAYS)),
      );
      await expect(svc.create(member, workspace, { name: 'x', expiresAt: 'kaputt' } as any)).rejects.toThrow();
      await expect(svc.create(member, workspace, { name: 'x' } as any)).rejects.toThrow();
    });

    it('is blocked for members when the API is restricted to admins', async () => {
      const { svc } = build();
      const restricted = { id: WS, settings: { api: { restrictToAdmins: true } } } as any;
      await expect(svc.create(member, restricted, { name: 'x', expiresAt: iso(day * 30) } as any)).rejects.toThrow(/restricted/);
      await expect(svc.create(admin, restricted, { name: 'x', expiresAt: iso(day * 30) } as any)).resolves.toBeDefined();
    });
  });

  describe('list', () => {
    it('only privileged roles may list all keys', async () => {
      const { svc } = build();
      await expect(svc.list(member, workspace, true)).rejects.toThrow();
      await expect(svc.list(member, workspace, false)).resolves.toBeDefined();
      await expect(svc.list(owner, workspace, true)).resolves.toBeDefined();
    });
  });

  describe('revoke / rename', () => {
    it('lets creators manage their own keys and audits it', async () => {
      const { svc, audit } = build({ key: { id: 'k', creatorId: 'm', name: 'a' } });
      await svc.revoke(member, workspace, 'k');
      expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ event: 'api_key.deleted' }));
    });

    it('forbids other members, 404 for unknown keys', async () => {
      const { svc } = build({ key: { id: 'k', creatorId: 'someone', name: 'a' } });
      await expect(svc.revoke(member, workspace, 'k')).rejects.toThrow();
      const none = build({ key: undefined });
      await expect(none.svc.revoke(member, workspace, 'k')).rejects.toThrow(/not found/i);
    });

    it('lets an admin revoke a member key but not an owner key', async () => {
      const mine = build({ key: { id: 'k', creatorId: 'm2', name: 'a' }, creator: { id: 'm2', role: 'member', workspaceId: WS } });
      await expect(mine.svc.revoke(admin, workspace, 'k')).resolves.toBeUndefined();
      const hers = build({ key: { id: 'k', creatorId: 'o2', name: 'a' }, creator: { id: 'o2', role: 'owner', workspaceId: WS } });
      await expect(hers.svc.revoke(admin, workspace, 'k')).rejects.toThrow(/equal to or above/);
    });
  });

  describe('validateApiKey', () => {
    const payload = { apiKeyId: 'k', sub: 'u', workspaceId: WS } as any;
    const live = { id: 'k', creatorId: 'u', scopes: ['read'], expiresAt: new Date(Date.now() + day), lastUsedAt: new Date() };

    it('accepts a valid key and returns its scopes', async () => {
      const { svc } = build({ key: live, user: { id: 'u', role: 'member', workspaceId: WS } });
      const res = await svc.validateApiKey(payload);
      expect(res.apiKey).toEqual({ id: 'k', scopes: ['read'] });
    });

    it('rejects unknown/revoked, expired keys, disabled users and restricted workspaces', async () => {
      await expect(build({ key: undefined }).svc.validateApiKey(payload)).rejects.toThrow(/revoked or unknown/);
      await expect(
        build({ key: { ...live, expiresAt: new Date(Date.now() - 1000) }, user: { id: 'u', workspaceId: WS } }).svc.validateApiKey(payload),
      ).rejects.toThrow(/expired/);
      await expect(
        build({ key: live, user: { id: 'u', workspaceId: WS, deactivatedAt: new Date() } }).svc.validateApiKey(payload),
      ).rejects.toThrow();
      await expect(
        build({
          key: live,
          user: { id: 'u', role: 'member', workspaceId: WS },
          workspace: { id: WS, settings: { api: { restrictToAdmins: true } } },
        }).svc.validateApiKey(payload),
      ).rejects.toThrow(/restricted/);
      await expect(build({}).svc.validateApiKey({} as any)).rejects.toThrow();
    });

    it('falls back to read-only when stored scopes are broken', async () => {
      const { svc } = build({ key: { ...live, scopes: 'weird' }, user: { id: 'u', role: 'member', workspaceId: WS } });
      expect((await svc.validateApiKey(payload)).apiKey.scopes).toEqual(['read']);
    });
  });
});
