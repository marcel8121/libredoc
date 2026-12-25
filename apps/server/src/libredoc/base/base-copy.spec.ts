import { DummyDriver, Kysely, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler } from 'kysely';
import { copyBasesForPages } from './base-copy';

const WS = '99999999-9999-4999-8999-999999999999';
const OLD = '11111111-1111-4111-8111-111111111111';
const NEW = '22222222-2222-4222-8222-222222222222';
const OLD_PLAIN = '33333333-3333-4333-8333-333333333333';
const NEW_PLAIN = '44444444-4444-4444-8444-444444444444';
const USER = '55555555-5555-4555-8555-555555555555';

function fakeDb(baseRows: any[]) {
  const log: { sql: string; params: readonly unknown[] }[] = [];
  const driver = new (class extends DummyDriver {
    async acquireConnection() {
      return {
        async executeQuery(q: any) {
          log.push({ sql: q.sql, params: q.parameters });
          const isSelect = /^select/i.test(q.sql);
          return { rows: isSelect ? baseRows : [], numAffectedRows: isSelect ? undefined : 3n };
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

describe('copyBasesForPages', () => {
  it('copies properties, views and rows of a base to the new page', async () => {
    const { db, log } = fakeDb([{ id: OLD, workspaceId: WS, baseSchemaVersion: 2 }]);
    const res = await copyBasesForPages(db as any, new Map([[OLD, NEW], [OLD_PLAIN, NEW_PLAIN]]), USER);
    expect(res).toEqual({ bases: 1, properties: 3, views: 3, rows: 3 });

    const inserts = log.filter((l) => /^\s*insert into/i.test(l.sql));
    expect(inserts.map((l) => /insert into\s+"?(\w+)"?/i.exec(l.sql)![1])).toEqual(['base_properties', 'base_views', 'base_rows']);
    for (const ins of inserts) {
      expect(ins.params).toContain(NEW);
      expect(ins.params).not.toContain(NEW_PLAIN);
    }
    expect(inserts[1].params).toContain(USER);
    expect(inserts[2].params).toEqual(expect.arrayContaining([USER, OLD, WS]));
  });

  it('reads only non-deleted rows and properties, each within the workspace', async () => {
    const { db, log } = fakeDb([{ id: OLD, workspaceId: WS, baseSchemaVersion: 1 }]);
    await copyBasesForPages(db as any, new Map([[OLD, NEW]]), USER);
    const props = log.find((l) => /insert into base_properties/i.test(l.sql))!;
    const rows = log.find((l) => /insert into base_rows/i.test(l.sql))!;
    const views = log.find((l) => /insert into base_views/i.test(l.sql))!;
    for (const q of [props, rows]) expect(q.sql).toMatch(/deleted_at IS NULL/i);
    for (const q of [props, rows, views]) expect(q.sql).toMatch(/workspace_id = \$\d+::uuid/i);
    expect(props.sql).toMatch(/type <> 'relation'/);
  });

  it('never copies guest links, links or type conversions', async () => {
    const { db, log } = fakeDb([{ id: OLD, workspaceId: WS, baseSchemaVersion: 1 }]);
    await copyBasesForPages(db as any, new Map([[OLD, NEW]]), USER);
    const all = log.map((l) => l.sql).join('\n');
    expect(all).not.toMatch(/base_view_shares|base_row_links|base_pending_conversions/);
    expect(all).not.toMatch(/pending_type|pending_token/);
  });

  it('makes the new page a base, in the same workspace', async () => {
    const { db, log } = fakeDb([{ id: OLD, workspaceId: WS, baseSchemaVersion: 4 }]);
    await copyBasesForPages(db as any, new Map([[OLD, NEW]]), USER);
    const upd = log.find((l) => /^update pages/i.test(l.sql))!;
    expect(upd.sql).toMatch(/is_base = true/);
    expect(upd.sql).toMatch(/workspace_id/);
    expect(upd.params).toEqual(expect.arrayContaining([4, NEW, WS]));
  });

  it('copies nothing without a base', async () => {
    const { db, log } = fakeDb([]);
    const res = await copyBasesForPages(db as any, new Map([[OLD_PLAIN, NEW_PLAIN]]), USER);
    expect(res).toEqual({ bases: 0, properties: 0, views: 0, rows: 0 });
    expect(log.filter((l) => !/^select/i.test(l.sql))).toHaveLength(0);
  });

  it('empty mapping: no query', async () => {
    const { db, log } = fakeDb([]);
    await copyBasesForPages(db as any, new Map(), USER);
    expect(log).toHaveLength(0);
  });
});
