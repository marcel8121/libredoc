import { SsoAuthService } from './sso-auth.service';

jest.mock('openid-client', () => ({}));

const WS = { id: 'w', emailDomains: [] as string[] };
const PROVIDER = { id: 'p', allowSignup: true };
const profile = (emailVerified: boolean) => ({
  subject: 's',
  email: 'ada@example.org',
  emailVerified,
  name: 'Ada',
});

function build(opts: { existing?: any; session?: any; link?: any } = {}) {
  const inserted: any[] = [];
  const query: any = new Proxy(
    {},
    {
      get: (_t, name) => {
        if (name === 'executeTakeFirst') return async () => opts.link;
        if (name === 'execute') return async () => [];
        if (name === 'values') return (v: any) => (inserted.push(v), query);
        return () => query;
      },
    },
  );
  const db: any = {
    selectFrom: () => query,
    insertInto: () => query,
    deleteFrom: () => query,
    updateTable: () => query,
    transaction: () => ({ execute: (fn: any) => fn(db) }),
  };
  const signup = jest.fn().mockResolvedValue({ id: 'new' });
  const service: any = new SsoAuthService(
    db,
    {} as any,
    {
      findByEmail: async () => opts.existing,
      findById: async () => ({ id: 'u', role: 'member', workspaceId: 'w' }),
    } as any,
    { signup } as any,
    { verifyJwt: async () => ({ sub: 'u', workspaceId: 'w', sessionId: 'x' }) } as any,
    {} as any,
    {} as any,
    {} as any,
    { logWithContext: jest.fn() } as any,
    { findActiveById: async () => opts.session } as any,
  );
  return { service, inserted, signup };
}

describe('SSO sign-up and linking', () => {
  it('needs a confirmed address when the workspace limits email domains', async () => {
    const { service, signup } = build();
    const limited = { ...WS, emailDomains: ['example.org'] };
    await expect(service.resolveUser(limited, PROVIDER, profile(false))).rejects.toThrow(/did not confirm/);
    expect(signup).not.toHaveBeenCalled();
    await expect(service.resolveUser(limited, PROVIDER, profile(true))).resolves.toEqual({ id: 'new' });
  });

  it('does not join an account whose address was never confirmed', async () => {
    const base = { id: 'u', role: 'member', workspaceId: 'w' };
    const unproven = build({ existing: { ...base, hasGeneratedPassword: true, emailVerifiedAt: null } });
    await expect(unproven.service.resolveUser(WS, PROVIDER, profile(true))).rejects.toThrow(/already exists/);
    expect(unproven.inserted).toEqual([]);
    const normal = build({ existing: { ...base, hasGeneratedPassword: false, emailVerifiedAt: null } });
    await expect(normal.service.resolveUser(WS, PROVIDER, profile(true))).resolves.toMatchObject({ id: 'u' });
  });

  it('connects a provider only for a session that is still active', async () => {
    const link = (session: any) => {
      const b = build({ session });
      return b.service
        .linkToCurrentUser({ cookies: { authToken: 't' } }, WS, PROVIDER, profile(true))
        .then(() => b.inserted.length);
    };
    await expect(link(undefined)).rejects.toThrow(/sign in again/);
    await expect(link({ userId: 'other', lastActiveAt: new Date() })).rejects.toThrow(/sign in again/);
    await expect(link({ userId: 'u', lastActiveAt: new Date(0) })).rejects.toThrow(/sign in again/);
    await expect(link({ userId: 'u', lastActiveAt: new Date() })).resolves.toBe(1);
  });
});
