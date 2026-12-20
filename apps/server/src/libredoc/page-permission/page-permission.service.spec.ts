// LibreDoc (AGPL-3.0). Tests fuer die Schutzregeln der Seitenrechte (A2).
import { BadRequestException } from '@nestjs/common';
import { PagePermissionService } from './page-permission.service';

function make(overrides: { writers?: number; users?: any[]; groups?: any[] } = {}) {
  const query = (rows: any[]) => {
    const q: any = {
      select: () => q,
      where: () => q,
      execute: async () => rows,
    };
    return q;
  };
  const db: any = {
    selectFrom: (t: string) =>
      query(t === 'users' ? (overrides.users ?? []) : (overrides.groups ?? [])),
  };
  const repo: any = {
    countWritersByPageAccessId: jest.fn().mockResolvedValue(overrides.writers ?? 1),
  };
  const service = new PagePermissionService(
    db,
    {} as any,
    repo,
    {} as any,
    { del: jest.fn() } as any,
    { log: jest.fn() } as any,
  ) as any;
  return service;
}

describe('PagePermissionService (Schutzregeln)', () => {
  it('verlangt genau ein Ziel (Person oder Gruppe)', () => {
    const s = make();
    expect(() => s.assertSingleTarget({ pageId: 'p' })).toThrow(BadRequestException);
    expect(() =>
      s.assertSingleTarget({ pageId: 'p', userId: 'u', groupId: 'g' }),
    ).toThrow(BadRequestException);
    expect(() => s.assertSingleTarget({ pageId: 'p', userId: 'u' })).not.toThrow();
  });

  it('verbietet, den letzten Bearbeiter zu entfernen oder herabzustufen', async () => {
    await expect(make({ writers: 1 }).assertNotLastWriter('a', {})).rejects.toThrow(
      BadRequestException,
    );
    await expect(
      make({ writers: 2 }).assertNotLastWriter('a', {}),
    ).resolves.toBeUndefined();
  });

  it('lehnt Personen und Gruppen ausserhalb des Arbeitsbereichs ab', async () => {
    // die Abfrage filtert nach Arbeitsbereich: fehlende Treffer = unbekannt
    await expect(
      make({ users: [] }).assertBelongToWorkspace(['u1'], [], 'w'),
    ).rejects.toThrow('Unknown user');
    await expect(
      make({ groups: [] }).assertBelongToWorkspace([], ['g1'], 'w'),
    ).rejects.toThrow('Unknown group');
  });

  it('liefert Namen fuer das Audit-Log, wenn alle Ziele gueltig sind', async () => {
    const names = await make({
      users: [{ id: 'u1', name: 'Anna' }],
      groups: [{ id: 'g1', name: 'Team' }],
    }).assertBelongToWorkspace(['u1'], ['g1'], 'w');
    expect(names.get('u1')).toBe('Anna');
    expect(names.get('g1')).toBe('Team');
  });
});
