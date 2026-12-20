import { ForbiddenException, HttpException, NotFoundException } from '@nestjs/common';
import { SubjectReportService } from './subject-report.service';
import { setWorkspaceRoles } from '../roles/role-store';

const WS = '99999999-9999-4999-8999-999999999999';
const OTHER_WS = '88888888-8888-4888-8888-888888888888';

/** Kysely-Attrappe: merkt sich jede Abfrage (Tabelle, Spalten, Bedingungen). */
function fakeDb() {
  const queries: { table: string; selects: any[]; wheres: any[][] }[] = [];
  const db: any = {
    selectFrom(table: string) {
      const q = { table, selects: [] as any[], wheres: [] as any[][] };
      queries.push(q);
      const chain: any = new Proxy(
        {},
        {
          get(_t, prop: string) {
            if (prop === 'execute') return async () => [];
            if (prop === 'executeTakeFirst') return async () => undefined;
            if (prop === 'then') return undefined;
            return (...args: any[]) => {
              if (prop === 'select') q.selects.push(args[0]);
              if (prop === 'where') q.wheres.push(args);
              return chain;
            };
          },
        },
      );
      return chain;
    },
  };
  return { db, queries };
}

function build(target: any) {
  const { db, queries } = fakeDb();
  const userRepo = { findById: jest.fn().mockResolvedValue(target) };
  const audit = { log: jest.fn() };
  const svc = new SubjectReportService(db, userRepo as any, audit as any);
  return { svc, userRepo, audit, queries };
}

const workspace: any = { id: WS };
const owner: any = { id: 'o', workspaceId: WS, role: 'owner' };
const admin: any = { id: 'a', workspaceId: WS, role: 'admin' };
const member: any = { id: 'm', workspaceId: WS, role: 'member' };
const person = (over: any = {}) => ({ id: 't', workspaceId: WS, role: 'member', name: 'T', email: 't@example.org', password: '$argon2id$x', ...over });

describe('SubjectReportService.create', () => {
  beforeEach(() => setWorkspaceRoles(WS, []));

  it('liefert Bericht, schreibt Audit ohne Berichtsinhalt', async () => {
    const { svc, audit } = build(person());
    const r: any = await svc.create(admin, workspace, 't');
    expect(r.report).toBe('subject-access');
    expect(r.account).toMatchObject({ id: 't', email: 't@example.org', status: 'active' });
    expect(r.notes.length).toBeGreaterThan(0);
    expect(JSON.stringify(r)).not.toContain('argon2');
    expect(audit.log).toHaveBeenCalledTimes(1);
    const entry = audit.log.mock.calls[0][0];
    expect(entry).toMatchObject({ event: 'user.privacy_report_created', resourceId: 't', metadata: { requestedBy: 'a' } });
    expect(JSON.stringify(entry)).not.toContain('t@example.org');
  });

  it('ohne Recht "members" nicht, und es wird nicht gelesen', async () => {
    const { svc, audit, queries } = build(person());
    await expect(svc.create(member, workspace, 't')).rejects.toThrow(ForbiddenException);
    expect(queries).toHaveLength(0);
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('nicht fuer Personen mit gleichem oder hoeherem Rang', async () => {
    for (const role of ['owner', 'admin']) {
      const { svc, queries, audit } = build(person({ role }));
      await expect(svc.create(admin, workspace, 't')).rejects.toThrow(/equal to or above/);
      expect(queries).toHaveLength(0);
      expect(audit.log).not.toHaveBeenCalled();
    }
  });

  it('Besitzer darf alle Konten und deaktivierte Konten', async () => {
    const { svc } = build(person({ role: 'admin', deactivatedAt: new Date() }));
    const r: any = await svc.create(owner, workspace, 't');
    expect(r.account.status).toBe('deactivated');
  });

  it('geloeschte, unbekannte und fremde Konten: 404', async () => {
    await expect(build(undefined).svc.create(admin, workspace, 'x')).rejects.toThrow(NotFoundException);
    await expect(build(person({ deletedAt: new Date() })).svc.create(admin, workspace, 't')).rejects.toThrow(NotFoundException);
    await expect(build(person({ workspaceId: OTHER_WS })).svc.create(admin, workspace, 't')).rejects.toThrow(NotFoundException);
  });

  it('Drosselung je Administrator', async () => {
    const { svc } = build(person());
    for (let i = 0; i < 10; i++) await svc.create(admin, workspace, 't');
    await expect(svc.create(admin, workspace, 't')).rejects.toThrow(HttpException);
    // andere Person ist nicht betroffen
    await expect(svc.create(owner, workspace, 't')).resolves.toBeDefined();
  });

  it('jede Abfrage ist auf den Arbeitsbereich begrenzt und liest keine Zugangsdaten-Spalten', async () => {
    const { svc, queries } = build(person());
    await svc.create(admin, workspace, 't');
    expect(queries.length).toBeGreaterThanOrEqual(12);
    for (const q of queries) {
      const scoped = q.wheres.some(([col, op, val]) => typeof col === 'string' && /workspaceId$/.test(col) && op === '=' && val === WS);
      expect({ table: q.table, scoped }).toEqual({ table: q.table, scoped: true });
      expect(JSON.stringify(q.selects)).not.toMatch(/password|secret|backupCodes|token|textContent|content"|title|fileName/i);
    }
  });
});
