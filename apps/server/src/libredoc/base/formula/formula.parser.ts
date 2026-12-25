// LibreDoc (AGPL-3.0).
import { FormulaAst, FormulaError, LIMITS, Op } from './formula.types';
import { FUNCTION_NAMES, arityOf } from './formula.functions';

type Tok =
  | { k: 'num'; v: number; pos: number }
  | { k: 'str'; v: string; pos: number }
  | { k: 'id'; v: string; pos: number }
  | { k: 'p'; v: string; pos: number };

const PUNCT = ['(', ')', ',', '+', '-', '*', '/', '%'];

export function tokenize(src: string): Tok[] {
  if (src.length > LIMITS.maxSource) throw new FormulaError(`The formula is too long (limit ${LIMITS.maxSource} characters)`, 0);
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    if (out.length > LIMITS.maxTokens) throw new FormulaError('The formula is too complex', i);
    const c = src[i];
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
      i++;
    } else if (c >= '0' && c <= '9') {
      let j = i;
      while (j < src.length && src[j] >= '0' && src[j] <= '9') j++;
      if (src[j] === '.' && src[j + 1] >= '0' && src[j + 1] <= '9') {
        j++;
        while (j < src.length && src[j] >= '0' && src[j] <= '9') j++;
      }
      const n = Number(src.slice(i, j));
      if (!Number.isFinite(n) || n > 1e15) throw new FormulaError('Number too large', i);
      out.push({ k: 'num', v: n, pos: i });
      i = j;
    } else if (c === '"') {
      let j = i + 1;
      let s = '';
      for (;;) {
        if (j >= src.length) throw new FormulaError('Text is not closed (missing ")', i);
        const d = src[j];
        if (d === '"') break;
        if (d === '\\') {
          const e = src[j + 1];
          if (e === '"' || e === '\\') s += e;
          else if (e === 'n') s += '\n';
          else if (e === 't') s += '\t';
          else throw new FormulaError('Unknown escape in text (allowed: \\" \\\\ \\n \\t)', j);
          j += 2;
        } else {
          s += d;
          j++;
        }
        if (s.length > LIMITS.maxResultText) throw new FormulaError('Text in the formula is too long', i);
      }
      out.push({ k: 'str', v: s, pos: i });
      i = j + 1;
    } else if (/[A-Za-z_]/.test(c)) {
      let j = i;
      while (j < src.length && /[A-Za-z0-9_]/.test(src[j])) j++;
      out.push({ k: 'id', v: src.slice(i, j), pos: i });
      i = j;
    } else {
      const two = src.slice(i, i + 2);
      if (['==', '!=', '<=', '>=', '&&', '||'].includes(two)) {
        out.push({ k: 'p', v: two, pos: i });
        i += 2;
      } else if (PUNCT.includes(c) || c === '<' || c === '>' || c === '!') {
        out.push({ k: 'p', v: c, pos: i });
        i++;
      } else {
        throw new FormulaError(`Unexpected character "${c}"`, i);
      }
    }
  }
  return out;
}

export function parseFormula(src: string): FormulaAst {
  const toks = tokenize(src);
  if (toks.length === 0) throw new FormulaError('The formula is empty', 0);
  let p = 0;
  let nodes = 0;
  const node = <T extends FormulaAst>(n: T): T => {
    if (++nodes > LIMITS.maxNodes) throw new FormulaError('The formula is too complex', toks[Math.min(p, toks.length - 1)].pos);
    return n;
  };
  const peek = () => toks[p];
  const isP = (v: string) => peek()?.k === 'p' && (peek() as any).v === v;
  const eat = (v: string) => {
    if (!isP(v)) throw new FormulaError(`Expected "${v}"`, peek()?.pos ?? src.length);
    p++;
  };

  const parseOr = (d: number): FormulaAst => {
    let left = parseAnd(d);
    if (!isP('||')) return left;
    const args = [left];
    while (isP('||')) {
      p++;
      args.push(parseAnd(d));
    }
    return node({ t: 'or', args });
  };
  const parseAnd = (d: number): FormulaAst => {
    const left = parseEq(d);
    if (!isP('&&')) return left;
    const args = [left];
    while (isP('&&')) {
      p++;
      args.push(parseEq(d));
    }
    return node({ t: 'and', args });
  };
  const binary = (next: (d: number) => FormulaAst, ops: string[]) => (d: number): FormulaAst => {
    let left = next(d);
    while (peek()?.k === 'p' && ops.includes((peek() as any).v)) {
      const op = (peek() as any).v as Op;
      p++;
      left = node({ t: 'op', op, a: left, b: next(d) });
    }
    return left;
  };
  const parseMul = (d: number): FormulaAst => binary(parseUnary, ['*', '/', '%'])(d);
  const parseAdd = (d: number): FormulaAst => binary(parseMul, ['+', '-'])(d);
  const parseRel = (d: number): FormulaAst => binary(parseAdd, ['<', '>', '<=', '>='])(d);
  const parseEq = (d: number): FormulaAst => binary(parseRel, ['==', '!='])(d);

  const parseUnary = (d: number): FormulaAst => {
    if (d > LIMITS.maxParseDepth) throw new FormulaError('The formula is nested too deeply', peek()?.pos ?? 0);
    if (isP('-')) {
      p++;
      return node({ t: 'op', op: 'neg', a: parseUnary(d + 1) });
    }
    if (isP('!')) {
      p++;
      return node({ t: 'op', op: 'not', a: parseUnary(d + 1) });
    }
    return parsePrimary(d + 1);
  };

  const parsePrimary = (d: number): FormulaAst => {
    if (d > LIMITS.maxParseDepth) throw new FormulaError('The formula is nested too deeply', peek()?.pos ?? 0);
    const t = peek();
    if (!t) throw new FormulaError('The formula ends too early', src.length);
    if (t.k === 'num') {
      p++;
      return node({ t: 'num', v: t.v });
    }
    if (t.k === 'str') {
      p++;
      return node({ t: 'str', v: t.v });
    }
    if (t.k === 'p' && t.v === '(') {
      p++;
      const e = parseOr(d + 1);
      eat(')');
      return e;
    }
    if (t.k === 'id') {
      const lower = t.v.toLowerCase();
      if (!isNextP('(')) {
        p++;
        if (lower === 'true') return node({ t: 'bool', v: true });
        if (lower === 'false') return node({ t: 'bool', v: false });
        if (lower === 'null') return node({ t: 'null' });
        throw new FormulaError(`Unknown word "${t.v}" (use prop("Name") for a property, "text" for text)`, t.pos);
      }
      p += 2;
      const args: FormulaAst[] = [];
      if (!isP(')')) {
        for (;;) {
          if (args.length >= LIMITS.maxArgs) throw new FormulaError('Too many arguments', peek()?.pos ?? 0);
          args.push(parseOr(d + 1));
          if (isP(',')) p++;
          else break;
        }
      }
      eat(')');
      return buildCall(lower, t.v, args, t.pos);
    }
    throw new FormulaError(`Unexpected "${(t as any).v}"`, t.pos);
  };
  const isNextP = (v: string) => toks[p + 1]?.k === 'p' && (toks[p + 1] as any).v === v;

  const buildCall = (lower: string, name: string, args: FormulaAst[], pos: number): FormulaAst => {
    if (lower === 'prop') {
      if (args.length !== 1 || args[0].t !== 'str') throw new FormulaError('prop() needs exactly one property name in quotes, e.g. prop("Price")', pos);
      return node({ t: 'propName', name: args[0].v });
    }
    if (lower === 'if') {
      if (args.length !== 3) throw new FormulaError('if() needs exactly three arguments: condition, value if true, value if false', pos);
      return node({ t: 'if', c: args[0], a: args[1], b: args[2] });
    }
    if (lower === 'and' || lower === 'or') {
      if (args.length < 1) throw new FormulaError(`${lower}() needs at least one argument`, pos);
      return node({ t: lower, args } as FormulaAst);
    }
    if (!FUNCTION_NAMES.has(lower)) throw new FormulaError(`Unknown function "${name}"`, pos);
    const { min, max } = arityOf(lower)!;
    if (args.length < min || args.length > max) {
      throw new FormulaError(`${name}() needs ${min === max ? min : max === Infinity ? `at least ${min}` : `${min} to ${max}`} argument(s)`, pos);
    }
    return node({ t: 'call', fn: lower, args });
  };

  const ast = parseOr(0);
  if (p < toks.length) throw new FormulaError(`Unexpected "${(toks[p] as any).v}"`, toks[p].pos);
  return ast;
}

export function resolveNames(
  ast: FormulaAst,
  idByName: ReadonlyMap<string, string>,
): { ast: FormulaAst; dependencies: string[] } {
  const deps = new Set<string>();
  const walk = (n: FormulaAst): FormulaAst => {
    switch (n.t) {
      case 'propName': {
        const id = idByName.get(n.name.trim().toLowerCase());
        if (!id) throw new FormulaError(`Unknown property "${n.name}"`);
        deps.add(id);
        return { t: 'prop', id };
      }
      case 'op':
        return { ...n, a: walk(n.a), ...(n.b ? { b: walk(n.b) } : {}) };
      case 'and':
      case 'or':
      case 'call':
        return { ...n, args: n.args.map(walk) } as FormulaAst;
      case 'if':
        return { t: 'if', c: walk(n.c), a: walk(n.a), b: walk(n.b) };
      default:
        return n;
    }
  };
  const resolved = walk(ast);
  return { ast: resolved, dependencies: [...deps].sort() };
}

/** Formulas have no notation with an exponent such as 1e-7. */
const printNumber = (n: number) =>
  String(n).includes('e') ? n.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 100 }) : String(n);

export function printFormula(ast: FormulaAst, nameById: ReadonlyMap<string, string>): string {
  const q = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\t/g, '\\t')}"`;
  const go = (n: FormulaAst, parent = 0): string => {
    switch (n.t) {
      case 'num':
        return printNumber(n.v);
      case 'str':
        return q(n.v);
      case 'bool':
        return n.v ? 'true' : 'false';
      case 'null':
        return 'null';
      case 'propName':
        return `prop(${q(n.name)})`;
      case 'prop':
        return `prop(${q(nameById.get(n.id) ?? n.id)})`;
      case 'if':
        return `if(${go(n.c)}, ${go(n.a)}, ${go(n.b)})`;
      case 'and':
        return n.args.length === 1 ? `and(${go(n.args[0])})` : wrap(n.args.map((a) => go(a, 2)).join(' && '), parent > 1);
      case 'or':
        return n.args.length === 1 ? `or(${go(n.args[0])})` : wrap(n.args.map((a) => go(a, 1)).join(' || '), parent > 0);
      case 'call':
        return `${n.fn}(${n.args.map((a) => go(a)).join(', ')})`;
      case 'op': {
        if (n.op === 'neg') return `-${go(n.a, 9)}`;
        if (n.op === 'not') return `!${go(n.a, 9)}`;
        const prec = PREC[n.op];
        return wrap(`${go(n.a, prec)} ${n.op} ${go(n.b!, prec + 1)}`, parent > prec);
      }
    }
  };
  const wrap = (s: string, yes: boolean) => (yes ? `(${s})` : s);
  return go(ast);
}
const PREC: Record<string, number> = { '==': 3, '!=': 3, '<': 4, '>': 4, '<=': 4, '>=': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6 };
