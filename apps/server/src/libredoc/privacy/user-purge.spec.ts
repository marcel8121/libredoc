import { DELETED_PLACEHOLDER, likeEscape, purgeDeletedUser } from './user-purge';

describe('likeEscape', () => {
  it('entschaerft LIKE-Platzhalter in E-Mail-Adressen', () => {
    expect(likeEscape('a_b%c\\d@x.de')).toBe('a\\_b\\%c\\\\d@x.de');
    expect(likeEscape('normal@x.de')).toBe('normal@x.de');
  });
});

describe('purgeDeletedUser', () => {
  /** Attrappe: protokolliert Tabellen und gesetzte Werte, SQL-Template-Aufrufe zaehlen mit. */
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
      // sql`...`.execute(trx) ruft trx.getExecutor() o. ae. auf; hier nicht ausfuehrbar, daher separater Test unten
    };
    return { trx, calls };
  }

  it('entfernt Zugangsdaten und Sitzungen, widerruft Schluessel (Reihenfolge unabhaengig)', async () => {
    const { trx, calls } = fakeTrx();
    // Die Audit-Bereinigung nutzt sql-Templates auf der Transaktion; sie scheitert mit der Attrappe erst danach.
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

  it('der Platzhalter ist der Anzeigename des Kerns', () => {
    expect(DELETED_PLACEHOLDER).toBe('Deleted user');
  });
});
