import {
  WindowLimiter,
  REPORT_SECTION_LIMIT,
  shapeAccount,
  shapeApiKey,
  shapeAuditEntry,
  shapeContentRef,
  shapeSession,
  toSection,
} from './subject-report.util';

const SECRET_WORDS = /password|hash|secret|backup|token|\$argon|\$2[aby]\$/i;

describe('subject report: field lists', () => {
  it('account contains no credentials, even if they are in the row', () => {
    const out = shapeAccount(
      {
        id: 'u1',
        name: 'Anna',
        email: 'a@example.org',
        role: 'member',
        password: '$argon2id$v=19$geheim',
        mfaSecret: 'JBSWY3DPEHPK3PXP',
        backupCodes: ['1111'],
        avatarUrl: 'x.png',
        lastLoginAt: new Date('2026-01-02T03:04:05Z'),
      },
      { roles: ['member'], mfaEnabled: true },
    );
    const json = JSON.stringify(out);
    expect(json).not.toMatch(SECRET_WORDS);
    expect(json).not.toContain('JBSWY3DPEHPK3PXP');
    expect(out).toMatchObject({
      id: 'u1',
      email: 'a@example.org',
      hasAvatar: true,
      status: 'active',
      twoFactorEnabled: true,
      lastLoginAt: '2026-01-02T03:04:05.000Z',
    });
  });

  it('deactivated account is reported as such', () => {
    const out = shapeAccount({ id: 'u', deactivatedAt: new Date() }, { roles: [], mfaEnabled: false });
    expect(out.status).toBe('deactivated');
  });

  it('API keys: only name, rights, times', () => {
    const out = shapeApiKey({ id: 'k', name: 'n', scopes: ['read'], token: 'abc.def.ghi', key: 'sk-123', deletedAt: null });
    expect(JSON.stringify(out)).not.toMatch(/abc\.def|sk-123|token/i);
    expect(out.scopes).toEqual(['read']);
  });

  it('session contains no session secret', () => {
    const out = shapeSession({ id: 's', ipAddress: '10.0.0.1', refreshToken: 'zzz', metadata: { secret: 1 } });
    expect(JSON.stringify(out)).not.toMatch(/zzz|secret|refresh/i);
    expect(out.ipAddress).toBe('10.0.0.1');
  });

  it('audit: no change details, IP only for own actions', () => {
    const base = { id: '1', event: 'page.created', createdAt: new Date(), resourceType: 'page', changes: { email: 'dritte@example.org' }, metadata: { x: 1 }, ipAddress: '10.0.0.1', userAgent: 'UA' };
    const own = shapeAuditEntry({ ...base, actorId: 'u' }, 'u');
    const other = shapeAuditEntry({ ...base, actorId: 'admin' }, 'u');
    expect(JSON.stringify(own)).not.toContain('dritte@example.org');
    expect(own).toMatchObject({ role: 'actor', ipAddress: '10.0.0.1', userAgent: 'UA' });
    expect(other).toMatchObject({ role: 'subject', ipAddress: null, userAgent: null });
  });

  it('content references without title and text', () => {
    const out = shapeContentRef({ id: 'p', slugId: 's', spaceId: 'sp', title: 'Geheim', content: { a: 1 }, textContent: 'text', fileName: 'x.pdf', fileExt: '.pdf', fileSize: '12' });
    const json = JSON.stringify(out);
    expect(json).not.toMatch(/Geheim|text|x\.pdf/);
    expect(out).toMatchObject({ id: 'p', slugId: 's', fileExt: '.pdf', fileSize: 12 });
  });
});

describe('toSection', () => {
  it('schneidet an der Obergrenze ab', () => {
    const rows = Array.from({ length: REPORT_SECTION_LIMIT + 1 }, (_, i) => i);
    const s = toSection(rows);
    expect(s.truncated).toBe(true);
    expect(s.items).toHaveLength(REPORT_SECTION_LIMIT);
    expect(s.count).toBe(REPORT_SECTION_LIMIT);
  });
  it('does not mark complete lists', () => {
    expect(toSection([1, 2, 3])).toEqual({ count: 3, truncated: false, items: [1, 2, 3] });
  });
});

describe('WindowLimiter', () => {
  it('locks after the limit and releases again after the time window', () => {
    let now = 0;
    const l = new WindowLimiter(2, 1000, () => now);
    expect(l.take('a')).toBe(true);
    expect(l.take('a')).toBe(true);
    expect(l.take('a')).toBe(false);
    expect(l.take('b')).toBe(true);
    now = 1001;
    expect(l.take('a')).toBe(true);
  });
});
