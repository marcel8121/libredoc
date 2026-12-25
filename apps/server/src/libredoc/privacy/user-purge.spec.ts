import { DELETED_PLACEHOLDER, emailPattern, purgeDeletedUser } from './user-purge';

describe('emailPattern', () => {
  const hits = (text: string) => new RegExp(emailPattern('a.b@x.de'), 'i').test(text);

  it('finds the address itself, in any spelling', () => {
    expect(hits('{"email": "a.b@x.de"}')).toBe(true);
    expect(hits('{"email": "A.B@X.de"}')).toBe(true);
    expect(hits('{"note": "mail to a.b@x.de."}')).toBe(true);
  });

  it('leaves similar addresses of other people alone', () => {
    for (const other of ['anna.a.b@x.de', 'a.b@x.dev', 'a.b@x.de.example', 'aXb@x.de']) expect(hits(`"${other}"`)).toBe(false);
  });
});

describe('purgeDeletedUser', () => {
  function fakeTrx() {
    const calls: { op: string; table: string; set?: any }[] = [];
    const chain = (op: string, table: string, set?: any): any => {
      const c: any = new Proxy(function () {}, {
        get: (_t, prop) => (prop === 'execute' ? async () => calls.push({ op, table, set }) : prop === 'set' ? (v: any) => chain(op, table, v) : () => c),
      });
      return c;
    };
    const trx: any = {
      updateTable: (t: string) => chain('update', t),
      deleteFrom: (t: string) => chain('delete', t),
    };
    return { trx, calls };
  }

  it('removes credentials and sessions, revokes keys (order-independent)', async () => {
    const { trx, calls } = fakeTrx();
    await purgeDeletedUser(trx, { id: 'u1', email: 'a@b.de', name: 'Anna' }, 'w1').catch(() => undefined);
    const del = calls.filter((c) => c.op === 'delete').map((c) => c.table);
    for (const t of ['userMfa', 'userTokens', 'userSessions', 'oauthAuthorizationCodes', 'oauthGrants', 'notifications', 'aiChatMessages', 'aiChats', 'workspaceInvitations']) {
      expect(del).toContain(t);
    }
    const users = calls.find((c) => c.op === 'update' && c.table === 'users')!;
    expect(users.set).toMatchObject({ password: null, lastLoginAt: null, lastActiveAt: null, locale: null, emailVerifiedAt: null });
    const keys = calls.find((c) => c.op === 'update' && c.table === 'apiKeys')!;
    expect(keys.set.deletedAt).toBeInstanceOf(Date);
  });

  it('the placeholder is the display name of the core', () => {
    expect(DELETED_PLACEHOLDER).toBe('Deleted user');
  });
});
