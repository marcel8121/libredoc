// LibreDoc (AGPL-3.0).
import { FormulaAst, FormulaError, LIMITS, Value, err } from './formula.types';
import { parseFormula, resolveNames } from './formula.parser';
import { evaluate, toCell } from './formula.eval';
import { getFunction } from './formula.functions';

export interface PropInfo {
  id: string;
  name: string;
  type: string;
  typeOptions: unknown;
}

export const FORMULA_READABLE_TYPES: ReadonlySet<string> = new Set([
  'text', 'longText', 'url', 'email', 'number', 'checkbox', 'select', 'status', 'multiSelect', 'date', 'createdAt', 'updatedAt', 'formula',
]);

export type Volatility = 'now' | 'today' | null;

export interface StoredFormula {
  source: string;
  ast: FormulaAst;
  dependencies: string[];
  volatile: Volatility;
  resultFormat?: Record<string, unknown>;
}

export function volatilityOf(ast: FormulaAst): Volatility {
  let found: Volatility = null;
  const stack: FormulaAst[] = [ast];
  while (stack.length) {
    const n = stack.pop()!;
    switch (n.t) {
      case 'call': {
        const v = getFunction(n.fn)?.volatile ?? null;
        if (v === 'now') return 'now';
        if (v === 'today') found = 'today';
        stack.push(...n.args);
        break;
      }
      case 'op':
        stack.push(n.a);
        if (n.b) stack.push(n.b);
        break;
      case 'and':
      case 'or':
        stack.push(...n.args);
        break;
      case 'if':
        stack.push(n.c, n.a, n.b);
        break;
    }
  }
  return found;
}

export const isStoredFormula = (o: unknown): o is StoredFormula =>
  !!o && typeof o === 'object' && typeof (o as any).source === 'string' && !!(o as any).ast && Array.isArray((o as any).dependencies);

function formulaGraph(props: PropInfo[], except?: string): Map<string, string[]> {
  const g = new Map<string, string[]>();
  for (const p of props) {
    if (p.type !== 'formula' || p.id === except) continue;
    if (isStoredFormula(p.typeOptions)) g.set(p.id, p.typeOptions.dependencies);
  }
  return g;
}

function nestingDepth(g: Map<string, string[]>, from: string): number {
  const memo = new Map<string, number>();
  const visit = (id: string, path: Set<string>): number => {
    if (memo.has(id)) return memo.get(id)!;
    let d = 1;
    for (const dep of g.get(id) ?? []) if (g.has(dep) && !path.has(dep)) d = Math.max(d, 1 + visit(dep, new Set([...path, dep])));
    memo.set(id, d);
    return d;
  };
  return visit(from, new Set([from]));
}

export function compileFormula(source: string, props: PropInfo[], selfId: string): StoredFormula {
  const text = source.replace(/\u0000/g, '');
  const parsed = parseFormula(text);
  const idByName = new Map<string, string>();
  for (const p of props) idByName.set(p.name.trim().toLowerCase(), p.id);
  const { ast, dependencies } = resolveNames(parsed, idByName);

  const byId = new Map(props.map((p) => [p.id, p]));
  for (const dep of dependencies) {
    const p = byId.get(dep)!;
    if (dep === selfId) throw new FormulaError('A formula cannot refer to itself');
    if (!FORMULA_READABLE_TYPES.has(p.type)) throw new FormulaError(`The property "${p.name}" (${p.type}) cannot be used in a formula`);
  }

  const g = formulaGraph(props, selfId);
  g.set(selfId, dependencies);
  const color = new Map<string, number>();
  const visit = (id: string, trail: string[]): void => {
    color.set(id, 1);
    for (const d of g.get(id) ?? []) {
      if (!g.has(d)) continue;
      if (color.get(d) === 1) throw new FormulaError(`The formula would depend on itself (${[...trail, id, d].map((x) => byId.get(x)?.name ?? x).join(' → ')})`);
      if (!color.get(d)) visit(d, [...trail, id]);
    }
    color.set(id, 2);
  };
  visit(selfId, []);
  if (nestingDepth(g, selfId) > LIMITS.maxNestedFormulas) throw new FormulaError('Formulas are nested too deeply');

  let volatile = volatilityOf(ast);
  for (const dep of dependencies) {
    const p = byId.get(dep)!;
    if (p.type === 'formula' && isStoredFormula(p.typeOptions)) {
      const v = p.typeOptions.volatile;
      if (v === 'now') volatile = 'now';
      else if (v === 'today' && volatile !== 'now') volatile = 'today';
    }
  }
  return { source: text, ast, dependencies, volatile };
}

export interface RowMeta {
  createdAt: Date | string | null;
  updatedAt: Date | string | null;
}

const toIso = (d: Date | string | null): string | null => {
  if (!d) return null;
  const x = d instanceof Date ? d : new Date(d);
  return isNaN(+x) ? null : x.toISOString();
};

export function rawValue(p: PropInfo, cells: Record<string, unknown>, meta: RowMeta): Value {
  const v = cells[p.id];
  switch (p.type) {
    case 'text':
    case 'longText':
    case 'url':
    case 'email':
      return typeof v === 'string' ? v : null;
    case 'number':
      return typeof v === 'number' && Number.isFinite(v) ? v : null;
    case 'checkbox':
      return v === true;
    case 'select':
    case 'status': {
      const opts = ((p.typeOptions as any)?.options ?? []) as { id: string; name: string }[];
      return opts.find((o) => o.id === v)?.name ?? null;
    }
    case 'multiSelect': {
      const opts = ((p.typeOptions as any)?.options ?? []) as { id: string; name: string }[];
      const names = Array.isArray(v) ? v.map((id) => opts.find((o) => o.id === id)?.name).filter(Boolean) : [];
      return names.length ? names.join(', ') : null;
    }
    case 'date': {
      const start = v && typeof v === 'object' ? (v as { start?: unknown }).start : null;
      if (typeof start !== 'string') return null;
      if ((p.typeOptions as any)?.includeTime === true) {
        return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(start) ? { k: 'datetime', v: start.slice(0, 16) } : /^\d{4}-\d{2}-\d{2}/.test(start) ? { k: 'datetime', v: `${start.slice(0, 10)}T00:00` } : null;
      }
      return /^\d{4}-\d{2}-\d{2}/.test(start) ? { k: 'date', v: start.slice(0, 10) } : null;
    }
    case 'createdAt':
    case 'updatedAt': {
      const iso = toIso(p.type === 'createdAt' ? meta.createdAt : meta.updatedAt);
      return iso ? { k: 'datetime', v: iso.slice(0, 16) } : null;
    }
    default:
      return null;
  }
}

export function computeRowFormulas(
  props: PropInfo[],
  cells: Record<string, unknown>,
  meta: RowMeta,
  now: Date,
): { cells: Record<string, unknown>; nodes: number } {
  const formulas = props.filter((p) => p.type === 'formula' && isStoredFormula(p.typeOptions));
  if (formulas.length === 0) return { cells, nodes: 0 };
  const byId = new Map(props.map((p) => [p.id, p]));
  const memo = new Map<string, Value>();
  const active = new Set<string>();
  let nodes = 0;

  const valueOf = (id: string): Value => {
    const p = byId.get(id);
    if (!p) return err('REF', 'The property no longer exists');
    if (p.type !== 'formula') return rawValue(p, cells, meta);
    if (memo.has(id)) return memo.get(id)!;
    if (!isStoredFormula(p.typeOptions)) return err('REF', 'The formula is invalid');
    if (active.has(id) || active.size >= LIMITS.maxNestedFormulas) return err('DEPENDENCY', 'The formulas depend on each other');
    active.add(id);
    const r = evaluate(p.typeOptions.ast, { now, prop: valueOf });
    active.delete(id);
    nodes += r.nodes;
    memo.set(id, r.value);
    return r.value;
  };

  const out: Record<string, unknown> = { ...cells };
  for (const f of formulas) {
    const cell = toCell(valueOf(f.id));
    if (cell === null) delete out[f.id];
    else out[f.id] = cell;
  }
  return { cells: out, nodes };
}
