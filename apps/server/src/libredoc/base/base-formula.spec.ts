import { DummyDriver, Kysely, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler } from 'kysely';
import { applyFormulasToRow, FormulaBudgetError, publicTypeOptions, recomputeBase } from './base-formula';
import { compileFormula, PropInfo } from './formula/formula.compile';
import { LIMITS } from './formula/formula.types';

const NOW = new Date('2026-12-15T10:00:00Z');
const meta = { createdAt: new Date('2026-01-01T00:00:00Z'), updatedAt: new Date('2026-01-02T00:00:00Z') };
const P = (id: string, name: string, type: string, typeOptions: unknown = null): PropInfo => ({ id, name, type, typeOptions });
const props: PropInfo[] = [P('a', 'A', 'number'), P('b', 'B', 'number')];
const formula = (id: string, source: string, all: PropInfo[] = props): PropInfo => P(id, id.toUpperCase(), 'formula', compileFormula(source, all, id));

function fakeDb(rows: any[]) {
  const log: { sql: string; params: readonly unknown[] }[] = [];
  const driver = new (class extends DummyDriver {
    async acquireConnection() {
      return {
        async executeQuery(q: any) {
          log.push({ sql: q.sql, params: q.parameters });
          return { rows: /^select/i.test(q.sql) ? rows : [] };
        },
        async *streamQuery() {},
      } as any;
    }
  })();
  const db = new Kysely<any>({
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () => driver,
      createIntrospector: (d) => new PostgresIntrospector(d),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    },
  });
  return { db, log };
}
const row = (id: string, cells: Record<string, unknown>) => ({ id, cells, createdAt: meta.createdAt, updatedAt: meta.updatedAt });

describe('publicTypeOptions', () => {
  it('Formel: nur Text, Veraenderlichkeit, Ergebnisformat; kein Syntaxbaum', () => {
    const f = formula('f', 'prop("A") + 1');
    const pub: any = publicTypeOptions({ type: 'formula', typeOptions: { ...(f.typeOptions as object), resultFormat: { format: 'percent' } } });
    expect(Object.keys(pub).sort()).toEqual(['resultFormat', 'source', 'volatile']);
    expect(JSON.stringify(pub)).not.toContain('"ast"');
  });
  it('andere Typen unveraendert', () => {
    const o = { options: [] };
    expect(publicTypeOptions({ type: 'select', typeOptions: o })).toBe(o);
    expect(publicTypeOptions({ type: 'formula', typeOptions: { evil: 1 } })).toEqual({ evil: 1 }); // ungueltige Formel: nichts erfunden
  });
});

describe('applyFormulasToRow', () => {
  it('berechnet das Ergebnis in die Zellen', () => {
    const f = formula('f', 'prop("A") + prop("B")');
    expect(applyFormulasToRow([...props, f], { a: 1, b: 2 }, meta, NOW)).toEqual({ a: 1, b: 2, f: 3 });
  });
  it('zu grosse Zeile: Ergebnisse werden Fehlerwerte, die Zeile bleibt speicherbar', () => {
    const f = formula('f', 'concat(prop("T"), prop("T"))', [...props, P('t', 'T', 'text')]);
    const big = { t: 'x'.repeat(9000), a: 'y'.repeat(30000), b: 'z'.repeat(30000) } as Record<string, unknown>;
    const r = applyFormulasToRow([...props, P('t', 'T', 'text'), f], big, meta, NOW);
    expect(r.f).toEqual({ err: 'LIMIT' });
  });
  it('ohne Formeln unveraendert', () => {
    const cells = { a: 1 };
    expect(applyFormulasToRow(props, cells, meta, NOW)).toBe(cells);
  });
});

describe('recomputeBase', () => {
  it('schreibt nur geaenderte Zeilen und nie "zuletzt geaendert"', async () => {
    const f = formula('f', 'prop("A") * 2');
    const { db, log } = fakeDb([row('r1', { a: 1, f: 2 }), row('r2', { a: 5 }), row('r3', { a: 7, f: 999 })]);
    const res = await recomputeBase(db as any, 'page', [...props, f], NOW);
    expect(res).toEqual({ rows: 3, changed: 2 });
    const updates = log.filter((l) => /^update/i.test(l.sql));
    expect(updates).toHaveLength(2);
    for (const u of updates) {
      expect(u.sql).toMatch(/set "cells"/i);
      expect(u.sql).not.toMatch(/updatedAt|lastUpdatedById|updated_at/);
    }
    const written = updates.map((u) => JSON.stringify(u.params));
    expect(written[0]).toContain('"f":10');
    expect(written[1]).toContain('"f":14');
  });
  it('sperrt die Zeilen (FOR UPDATE) und liest nur nicht geloeschte der Base', async () => {
    const f = formula('f', 'prop("A") * 2');
    const { db, log } = fakeDb([]);
    await recomputeBase(db as any, 'page-1', [...props, f], NOW);
    const sel = log.find((l) => /^select/i.test(l.sql))!;
    expect(sel.sql).toMatch(/for update/i);
    expect(sel.sql).toMatch(/"deletedAt" is null/i);
    expect(sel.params).toContain('page-1');
  });
  it('ohne Formeln: keine Abfrage', async () => {
    const { db, log } = fakeDb([row('r1', { a: 1 })]);
    expect(await recomputeBase(db as any, 'page', props, NOW)).toEqual({ rows: 0, changed: 0 });
    expect(log).toHaveLength(0);
  });
  it('Fehler und Leerwerte: Ergebnis entfernt bzw. als Fehlerwert gespeichert', async () => {
    const f = formula('f', 'prop("A") / prop("B")');
    const { db, log } = fakeDb([row('r1', { a: 1, b: 0 }), row('r2', { f: 5 })]);
    await recomputeBase(db as any, 'page', [...props, f], NOW);
    const writes = log.filter((l) => /^update/i.test(l.sql)).map((l) => JSON.stringify(l.params));
    expect(writes[0]).toContain('"err":"DIV_BY_ZERO"');
    expect(writes[1]).not.toContain('"f"');
  });
  it('bricht ab, wenn die Rechenschritte das Budget ueberschreiten (nichts wird geschrieben)', async () => {
    const f = formula('f', 'prop("A") * 2 + prop("B") * 3');
    const many = Array.from({ length: 50 }, (_, i) => row('r' + i, { a: i, b: i }));
    const { db, log } = fakeDb(many);
    const saved = LIMITS.maxTotalNodes;
    (LIMITS as any).maxTotalNodes = 100;
    try {
      await expect(recomputeBase(db as any, 'page', [...props, f], NOW)).rejects.toThrow(FormulaBudgetError);
    } finally {
      (LIMITS as any).maxTotalNodes = saved;
    }
    expect(log.filter((l) => /^update/i.test(l.sql))).toHaveLength(0);
  });
});
