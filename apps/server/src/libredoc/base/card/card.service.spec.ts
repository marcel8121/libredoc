import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
jest.mock('@docmost/db/utils', () => ({ executeTx: async (db: any, fn: any) => fn(db) }));
import { BaseCardService } from './card.service';
import { MAX_COMMENTS_PER_PAGE, MAX_COMMENTS_PER_ROW, cleanComment } from './card.util';

/** Attrappe fuer Kysely: jeder Aufruf gibt die Kette zurueck, `execute*` liefert der Reihe nach die vorbereiteten Ergebnisse. */
function fakeDb(results: any[] = []) {
  const calls: { fn: string; args: any[] }[] = [];
  const queue = [...results];
  const chain: any = new Proxy(function () {}, {
    get: (_t, prop: string) => {
      if (prop === 'then') return undefined;
      if (prop.startsWith('execute')) {
        return async () => {
          calls.push({ fn: prop, args: [] });
          return queue.shift();
        };
      }
      return (...args: any[]) => {
        calls.push({ fn: prop, args });
        return chain;
      };
    },
  });
  return { db: chain, calls };
}

const user = { id: 'u1', name: 'Anna', avatarUrl: null } as any;
const page = { id: 'p1', spaceId: 's1' } as any;
const ROW = '8f0c2a62-5d70-4e55-9d3a-5b1f4c2a9e11';

function build(dbResults: any[], pageAccess: Record<string, any> = {}) {
  const { db, calls } = fakeDb(dbResults);
  const bases: any = { findBasePage: jest.fn().mockResolvedValue(page) };
  const access: any = {
    validateCanView: jest.fn().mockResolvedValue(undefined),
    validateCanEdit: jest.fn().mockResolvedValue(undefined),
    validateCanComment: jest.fn().mockResolvedValue(undefined),
    ...pageAccess,
  };
  const audit: any = { log: jest.fn() };
  return { service: new BaseCardService(db, bases, access, audit), access, audit, calls };
}

describe('cleanComment', () => {
  it('entfernt Steuer- und Richtungszeichen, behält Umbrüche, kürzt und trimmt', () => {
    expect(cleanComment('  Hallo\u0000 \u202Ewelt\r\nZeile 2  ')).toBe('Hallo welt\nZeile 2');
    expect(cleanComment('x'.repeat(5000))).toHaveLength(4000);
    expect(cleanComment('   ')).toBe('');
    expect(cleanComment(42)).toBe('');
  });
});

describe('BaseCardService: Kommentare', () => {
  it('legen verlangt das Kommentarrecht (wie Seitenkommentare), vor allem anderen', async () => {
    const { service, calls } = build([], { validateCanComment: jest.fn().mockRejectedValue(new ForbiddenException()) });
    await expect(service.createComment(user, 'w1', 'p1', ROW, 'Hallo')).rejects.toBeInstanceOf(ForbiddenException);
    expect(calls.some((c) => c.fn === 'insertInto')).toBe(false);
  });

  it('eine unbekannte Zeile gibt 404 (die Zeile wird beim Anlegen gesperrt)', async () => {
    const { service } = build([undefined]);
    await expect(service.createComment(user, 'w1', 'p1', ROW, 'Hallo')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('ein leerer Kommentar wird abgelehnt, ohne die Datenbank anzufassen', async () => {
    const { service, calls } = build([]);
    await expect(service.createComment(user, 'w1', 'p1', ROW, '  \u0000 ')).rejects.toBeInstanceOf(BadRequestException);
    expect(calls).toHaveLength(0);
  });

  it('die Grenzen pro Karte und pro Datenbank gelten, geprüft unter der Zeilensperre', async () => {
    const perRow = build([{ id: ROW }, { n: String(MAX_COMMENTS_PER_ROW) }]);
    await expect(perRow.service.createComment(user, 'w1', 'p1', ROW, 'Hallo')).rejects.toBeInstanceOf(BadRequestException);
    expect(perRow.calls.some((c) => c.fn === 'forUpdate')).toBe(true);
    expect(perRow.calls.some((c) => c.fn === 'insertInto')).toBe(false);
    const perPage = build([{ id: ROW }, { n: '3' }, { n: String(MAX_COMMENTS_PER_PAGE) }]);
    await expect(perPage.service.createComment(user, 'w1', 'p1', ROW, 'Hallo')).rejects.toBeInstanceOf(BadRequestException);
    expect(perPage.calls.some((c) => c.fn === 'insertInto')).toBe(false);
  });

  it('speichert den bereinigten Text mit Autor; das Audit-Log enthält nur die Länge', async () => {
    const saved = { id: 'c1', rowId: ROW, content: 'Hallo Welt', createdAt: 'x', updatedAt: 'x' };
    const { service, audit, calls } = build([{ id: ROW }, { n: '3' }, { n: '10' }, saved]);
    const res = await service.createComment(user, 'w1', 'p1', ROW, 'Hallo\u0000 Welt');
    const values = calls.find((c) => c.fn === 'values')!.args[0];
    expect(values).toMatchObject({ workspaceId: 'w1', pageId: 'p1', rowId: ROW, creatorId: 'u1', content: 'Hallo Welt' });
    expect(res.author).toEqual({ id: 'u1', name: 'Anna', avatarUrl: null });
    expect(audit.log).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(audit.log.mock.calls[0][0]);
    expect(logged).toContain('base.comment_created');
    expect(logged).not.toContain('Hallo');
  });

  it('ändern darf nur der Autor', async () => {
    const { service } = build([{ id: 'c1', creatorId: 'other', rowId: ROW }]);
    await expect(service.updateComment(user, 'w1', 'p1', 'c1', 'neu')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('löschen: eigene mit Leserecht, fremde nur mit Bearbeitungsrecht', async () => {
    const own = build([{ id: 'c1', creatorId: 'u1', rowId: ROW }, undefined]);
    await own.service.deleteComment(user, 'w1', 'p1', 'c1');
    expect(own.access.validateCanView).toHaveBeenCalled();
    expect(own.access.validateCanEdit).not.toHaveBeenCalled();

    const foreign = build([{ id: 'c2', creatorId: 'other', rowId: ROW }, undefined], {
      validateCanEdit: jest.fn().mockRejectedValue(new ForbiddenException()),
    });
    await expect(foreign.service.deleteComment(user, 'w1', 'p1', 'c2')).rejects.toBeInstanceOf(ForbiddenException);
    expect(foreign.calls.some((c) => c.fn === 'deleteFrom')).toBe(false);

    const mod = build([{ id: 'c3', creatorId: 'other', rowId: ROW }, undefined]);
    await expect(mod.service.deleteComment(user, 'w1', 'p1', 'c3')).resolves.toEqual({ deleted: 1 });
    expect(mod.access.validateCanEdit).toHaveBeenCalled();
  });

  it('ein Kommentar einer anderen Datenbank ist nicht auffindbar', async () => {
    const { service } = build([undefined]);
    await expect(service.deleteComment(user, 'w1', 'p1', 'c9')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('Lesen braucht das Leserecht', async () => {
    const { service } = build([], { validateCanView: jest.fn().mockRejectedValue(new ForbiddenException()) });
    await expect(service.listComments(user, 'w1', 'p1', ROW)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('Übersicht: Zahlen je Karte aus der Datenbank, ohne Checklisten zu laden', async () => {
    const { service, calls } = build([
      [{ rowId: 'r1', n: '3' }],
      [{ rowId: 'r1', total: '5', done: '2' }, { rowId: 'r2', total: '0', done: '0' }],
      [{ rowId: 'r2', n: '4' }],
    ]);
    const res = await service.summary(user, 'w1', 'p1');
    expect(res.items).toEqual({
      r1: { comments: 3, checklistDone: 2, checklistTotal: 5, files: 0 },
      r2: { comments: 0, checklistDone: 0, checklistTotal: 0, files: 4 },
    });
    expect(calls.some((c) => c.fn === 'groupBy' && c.args[0] === 'c.rowId')).toBe(true);
    expect(calls.some((c) => c.fn === 'limit')).toBe(false);
    expect(calls.some((c) => c.fn === 'select' && JSON.stringify(c.args).includes('"items"'))).toBe(false);
  });

  it('ohne Leserecht gibt es keinen Hinweis, ob ein Kommentar existiert (Recht vor Nachschlagen)', async () => {
    const { service, calls } = build([{ id: 'c1', creatorId: 'other', rowId: ROW }], { validateCanView: jest.fn().mockRejectedValue(new ForbiddenException()) });
    await expect(service.updateComment(user, 'w1', 'p1', 'c1', 'x')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.deleteComment(user, 'w1', 'p1', 'c1')).rejects.toBeInstanceOf(ForbiddenException);
    expect(calls.some((c) => c.fn === 'selectFrom')).toBe(false);
  });
});
