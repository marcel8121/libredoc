// LibreDoc (AGPL-3.0).
import { BadRequestException } from '@nestjs/common';
import { sql } from 'kysely';
import { KyselyDB, KyselyTransaction } from '@docmost/db/types/kysely.types';
import { MAX_ROWS, assertRowSize } from './base.util';
import { LIMITS } from './formula/formula.types';
import { PropInfo, computeRowFormulas, isStoredFormula } from './formula/formula.compile';

const json = (value: unknown) => (value ?? null) as any;

export const isFormulaProp = (p: PropInfo) => p.type === 'formula' && isStoredFormula(p.typeOptions);

export function publicTypeOptions(p: { type: string; typeOptions: unknown }): unknown {
  if (p.type !== 'formula' || !isStoredFormula(p.typeOptions)) return p.typeOptions;
  const { source, volatile, resultFormat } = p.typeOptions;
  return { source, volatile, ...(resultFormat ? { resultFormat } : {}) };
}

export class FormulaBudgetError extends BadRequestException {
  constructor() {
    super('The formula is too expensive for this database. Simplify it or reduce the number of rows.');
  }
}

function fitRow(cells: Record<string, unknown>, formulaIds: string[]): Record<string, unknown> {
  try {
    assertRowSize(cells);
    return cells;
  } catch {
    const out = { ...cells };
    for (const id of formulaIds) if (id in out) out[id] = { err: 'LIMIT' };
    return out;
  }
}

export function applyFormulasToRow(
  props: PropInfo[],
  cells: Record<string, unknown>,
  meta: { createdAt: Date | string | null; updatedAt: Date | string | null },
  now = new Date(),
): Record<string, unknown> {
  const ids = props.filter(isFormulaProp).map((p) => p.id);
  if (!ids.length) return cells;
  return fitRow(computeRowFormulas(props, cells, meta, now).cells, ids);
}

export interface RecomputeResult {
  rows: number;
  changed: number;
}

export async function recomputeBase(
  db: KyselyDB | KyselyTransaction,
  pageId: string,
  props: PropInfo[],
  now = new Date(),
): Promise<RecomputeResult> {
  const formulaIds = props.filter(isFormulaProp).map((p) => p.id);
  if (!formulaIds.length) return { rows: 0, changed: 0 };

  const rows = await (db as any)
    .selectFrom('baseRows')
    .select(['id', 'cells', 'createdAt', 'updatedAt'])
    .where('pageId', '=', pageId)
    .where('deletedAt', 'is', null)
    .orderBy('id')
    .limit(MAX_ROWS)
    .forUpdate()
    .execute();

  const started = Date.now();
  let nodes = 0;
  let changed = 0;
  const updates: { id: string; cells: Record<string, unknown> }[] = [];
  for (const row of rows as { id: string; cells: Record<string, unknown>; createdAt: Date; updatedAt: Date }[]) {
    const current = (row.cells ?? {}) as Record<string, unknown>;
    const r = computeRowFormulas(props, current, row, now);
    nodes += r.nodes;
    if (nodes > LIMITS.maxTotalNodes || Date.now() - started > LIMITS.maxTotalMs) throw new FormulaBudgetError();
    const next = fitRow(r.cells, formulaIds);
    if (formulaIds.some((id) => JSON.stringify(next[id] ?? null) !== JSON.stringify(current[id] ?? null))) {
      updates.push({ id: row.id, cells: next });
    }
  }
  for (const u of updates) {
    await (db as any).updateTable('baseRows').set({ cells: json(u.cells) }).where('id', '=', u.id).execute();
    changed++;
  }
  return { rows: rows.length, changed };
}

export async function pagesWithVolatileFormulas(db: KyselyDB, limit = 500): Promise<string[]> {
  const res = await sql<{ pageId?: string; page_id?: string }>`
    SELECT DISTINCT bp.page_id FROM base_properties bp
    JOIN pages p ON p.id = bp.page_id AND p.deleted_at IS NULL AND p.is_base = true
    WHERE bp.type = 'formula' AND bp.deleted_at IS NULL
      AND bp.type_options->>'volatile' IN ('now', 'today')
    LIMIT ${limit}`.execute(db);
  return res.rows.map((r) => (r.pageId ?? r.page_id) as string).filter(Boolean);
}
