// LibreDoc (AGPL-3.0).
import { DateV, FormulaAst, FormulaCell, LIMITS, Op, Value, err, isDateV, isErr } from './formula.types';
import { FnContext, dateToMs, getFunction, tidy, toStr } from './formula.functions';

export interface EvalEnv extends FnContext {
  prop(id: string): Value;
}

interface State {
  nodes: number;
}

export function evaluate(ast: FormulaAst, env: EvalEnv): { value: Value; nodes: number } {
  const st: State = { nodes: 0 };
  let value: Value;
  try {
    value = ev(ast, env, st);
  } catch (e) {
    if (e instanceof LimitHit) value = err('LIMIT', 'The formula is too complex');
    else value = err('TYPE', 'The formula could not be calculated');
  }
  if (typeof value === 'string' && value.length > LIMITS.maxResultText) value = err('LIMIT', 'The text is too long');
  return { value, nodes: st.nodes };
}

class LimitHit extends Error {}

function ev(n: FormulaAst, env: EvalEnv, st: State): Value {
  if (++st.nodes > LIMITS.maxEvalNodes) throw new LimitHit();
  switch (n.t) {
    case 'num':
      return n.v;
    case 'str':
      return n.v;
    case 'bool':
      return n.v;
    case 'null':
      return null;
    case 'propName':
      return err('REF', 'Unresolved property');
    case 'prop':
      return env.prop(n.id);
    case 'if': {
      const c = ev(n.c, env, st);
      if (isErr(c)) return c;
      if (c !== null && typeof c !== 'boolean') return err('TYPE', 'The condition of if() must be true or false');
      return ev(c === true ? n.a : n.b, env, st);
    }
    case 'and': {
      let sawNull = false;
      for (const a of n.args) {
        const v = ev(a, env, st);
        if (isErr(v)) return v;
        if (v === false) return false;
        if (v === null) sawNull = true;
        else if (v !== true) return err('TYPE', 'and() needs true or false values');
      }
      return sawNull ? null : true;
    }
    case 'or': {
      for (const a of n.args) {
        const v = ev(a, env, st);
        if (isErr(v)) return v;
        if (v === true) return true;
        if (v !== null && v !== false) return err('TYPE', 'or() needs true or false values');
      }
      return false;
    }
    case 'call': {
      const fn = getFunction(n.fn);
      if (!fn) return err('REF', `Unknown function ${n.fn}`);
      const args: Value[] = [];
      for (const a of n.args) {
        const v = ev(a, env, st);
        if (isErr(v) && !fn.acceptsErrors) return v;
        args.push(v);
      }
      return fn.run(args, env);
    }
    case 'op':
      return evOp(n.op, ev(n.a, env, st), n.b ? () => ev(n.b!, env, st) : undefined);
  }
}

function numOf(v: Value): number | null | Value {
  if (v === null) return null;
  if (typeof v === 'number') return v;
  return err('TYPE', 'A number is needed here');
}

function evOp(op: Op, a: Value, bThunk?: () => Value): Value {
  if (isErr(a)) return a;
  if (op === 'neg') {
    const x = numOf(a);
    return x === null ? null : typeof x === 'number' ? -x : (x as Value);
  }
  if (op === 'not') {
    if (a === null) return null;
    return typeof a === 'boolean' ? !a : err('TYPE', 'The ! operator needs true or false');
  }
  const b = bThunk!();
  if (isErr(b)) return b;
  if (op === '+' && (typeof a === 'string' || typeof b === 'string')) {
    const joined = toStr(a) + toStr(b);
    return joined.length > LIMITS.maxIntermediateText ? err('LIMIT', 'The text is too long') : joined;
  }
  switch (op) {
    case '==':
      return equal(a, b);
    case '!=':
      return !equal(a, b);
    case '<':
    case '>':
    case '<=':
    case '>=':
      return compare(op, a, b);
    default: {
      const x = numOf(a), y = numOf(b);
      if (isErr(x)) return x as Value;
      if (isErr(y)) return y as Value;
      if (x === null || y === null) return null;
      const p = x as number, q = y as number;
      let r: number;
      switch (op) {
        case '+': r = p + q; break;
        case '-': r = p - q; break;
        case '*': r = p * q; break;
        case '/':
          if (q === 0) return err('DIV_BY_ZERO', 'Division by zero');
          r = p / q;
          break;
        case '%':
          if (q === 0) return err('DIV_BY_ZERO', 'Division by zero');
          r = p % q;
          break;
        default:
          return err('TYPE', 'Unknown operator');
      }
      return Number.isFinite(r) ? r : err('TYPE', 'The result is not a finite number');
    }
  }
}

const dayKey = (d: DateV) => d.v.slice(0, 10);

function equal(a: Value, b: Value): boolean {
  if (a === null || b === null) return a === b;
  if (isDateV(a) && isDateV(b)) return a.k === b.k ? a.v === b.v : dayKey(a) === dayKey(b);
  if (isDateV(a) || isDateV(b)) return false;
  return a === b;
}

function compare(op: '<' | '>' | '<=' | '>=', a: Value, b: Value): boolean {
  if (a === null || b === null) return false;
  let x: number | string, y: number | string;
  if (isDateV(a) && isDateV(b)) {
    if (a.k === b.k) { x = dateToMs(a); y = dateToMs(b); }
    else { x = dayKey(a); y = dayKey(b); }
  } else if (typeof a === 'number' && typeof b === 'number') {
    x = a; y = b;
  } else if (typeof a === 'string' && typeof b === 'string') {
    x = a; y = b;
  } else {
    return false;
  }
  switch (op) {
    case '<': return x < y;
    case '>': return x > y;
    case '<=': return x <= y;
    default: return x >= y;
  }
}

export function toCell(v: Value): FormulaCell | null {
  if (v === null) return null;
  if (isErr(v)) return { err: v.err };
  if (isDateV(v)) return { start: v.v };
  if (typeof v === 'number') return Number.isFinite(v) ? tidy(v) : null;
  return v;
}
