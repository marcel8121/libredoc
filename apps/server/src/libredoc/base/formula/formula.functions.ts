// LibreDoc (AGPL-3.0).
import { DateV, ErrV, LIMITS, Value, err, isDateV, isErr } from './formula.types';

export interface FnContext {
  now: Date;
}

interface Fn {
  min: number;
  max: number;
  acceptsErrors?: boolean;
  volatile?: 'now' | 'today';
  run(args: Value[], ctx: FnContext): Value;
}

const MS = { minutes: 60_000, hours: 3_600_000, days: 86_400_000 } as const;
const MAX_DATE_MS = Date.UTC(9999, 11, 31, 23, 59);
const MIN_DATE_MS = Date.UTC(1, 0, 1);

export function toStr(v: Value): string {
  if (v === null || isErr(v)) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return String(v);
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  return v.v;
}

export function tidy(n: number): number {
  return Number(n.toPrecision(15));
}

const num = (v: Value): number | null | ErrV =>
  v === null ? null : typeof v === 'number' ? v : err('TYPE', 'A number is needed here');

export function dateToMs(d: DateV): number {
  const y = Number(d.v.slice(0, 4));
  const m = Number(d.v.slice(5, 7));
  const day = Number(d.v.slice(8, 10));
  if (d.k === 'date' || d.v.length < 16) return Date.UTC(y, m - 1, day);
  return Date.UTC(y, m - 1, day, Number(d.v.slice(11, 13)), Number(d.v.slice(14, 16)));
}

export function msToDate(ms: number, kind: 'date' | 'datetime'): DateV | ErrV {
  if (!Number.isFinite(ms) || ms < MIN_DATE_MS || ms > MAX_DATE_MS) return err('DATE', 'The date is out of range');
  const iso = new Date(ms).toISOString();
  return kind === 'date' ? { k: 'date', v: iso.slice(0, 10) } : { k: 'datetime', v: iso.slice(0, 16) };
}

const UNITS = ['days', 'hours', 'minutes', 'months', 'years'];
function unitOf(v: Value): string | ErrV {
  const u = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return UNITS.includes(u) ? u : err('TYPE', 'The unit must be "days", "hours", "minutes", "months" or "years"');
}

function numbers(args: Value[]): number[] | ErrV {
  const out: number[] = [];
  for (const a of args) {
    if (a === null) continue;
    if (typeof a !== 'number') return err('TYPE', 'Numbers are needed here');
    out.push(a);
  }
  return out;
}

function finite(n: number): Value {
  return Number.isFinite(n) ? tidy(n) : err('TYPE', 'The result is not a finite number');
}

function shift(n: number, places: number): number {
  const [digits, exponent = '0'] = String(n).split('e');
  return Number(`${digits}e${Number(exponent) + places}`);
}

/** Halves are rounded away from zero, as in a spreadsheet. */
function roundTo(n: number, places: number): number {
  const size = shift(Math.round(shift(Math.abs(n), places)), -places);
  return n < 0 && size !== 0 ? -size : size;
}

/** Wall-clock time of the server (variable TZ), because typed dates carry no time zone either. */
export function localIso(d: Date): string {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString();
}

const FUNCTIONS: Record<string, Fn> = {
  round: {
    min: 1, max: 2,
    run: ([n, p]) => {
      const x = num(n);
      if (x === null || isErr(x)) return x;
      const places = p === undefined || p === null ? 0 : p;
      if (typeof places !== 'number' || !Number.isInteger(places) || places < 0 || places > 10) return err('TYPE', 'Decimal places must be a whole number from 0 to 10');
      return finite(roundTo(x, places));
    },
  },
  floor: { min: 1, max: 1, run: ([n]) => unary(n, Math.floor) },
  ceil: { min: 1, max: 1, run: ([n]) => unary(n, Math.ceil) },
  abs: { min: 1, max: 1, run: ([n]) => unary(n, Math.abs) },
  sqrt: {
    min: 1, max: 1,
    run: ([n]) => {
      const x = num(n);
      if (x === null || isErr(x)) return x;
      return x < 0 ? err('TYPE', 'The square root of a negative number') : finite(Math.sqrt(x));
    },
  },
  min: { min: 1, max: LIMITS.maxArgs, run: (a) => agg(a, (xs) => Math.min(...xs)) },
  max: { min: 1, max: LIMITS.maxArgs, run: (a) => agg(a, (xs) => Math.max(...xs)) },
  sum: { min: 1, max: LIMITS.maxArgs, run: (a) => agg(a, (xs) => xs.reduce((s, x) => s + x, 0), 0) },
  mean: { min: 1, max: LIMITS.maxArgs, run: (a) => agg(a, mean) },
  average: { min: 1, max: LIMITS.maxArgs, run: (a) => agg(a, mean) },
  median: {
    min: 1, max: LIMITS.maxArgs,
    run: (a) =>
      agg(a, (xs) => {
        const s = [...xs].sort((x, y) => x - y);
        const mid = s.length >> 1;
        return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
      }),
  },
  mod: {
    min: 2, max: 2,
    run: ([a, b]) => {
      const x = num(a), y = num(b);
      if (isErr(x)) return x;
      if (isErr(y)) return y;
      if (x === null || y === null) return null;
      return y === 0 ? err('DIV_BY_ZERO', 'Division by zero') : finite(x % y);
    },
  },
  add: { min: 2, max: 2, run: ([a, b]) => binary(a, b, (x, y) => x + y) },
  subtract: { min: 2, max: 2, run: ([a, b]) => binary(a, b, (x, y) => x - y) },
  multiply: { min: 2, max: 2, run: ([a, b]) => binary(a, b, (x, y) => x * y) },
  divide: {
    min: 2, max: 2,
    run: ([a, b]) => {
      const y = num(b);
      if (typeof y === 'number' && y === 0) return err('DIV_BY_ZERO', 'Division by zero');
      return binary(a, b, (x, z) => x / z);
    },
  },
  pow: { min: 2, max: 2, run: ([a, b]) => binary(a, b, (x, y) => Math.pow(x, y)) },

  concat: {
    min: 1, max: LIMITS.maxArgs,
    run: (a) => {
      let out = '';
      for (const v of a) {
        out += toStr(v);
        if (out.length > LIMITS.maxIntermediateText) return err('LIMIT', 'The text is too long');
      }
      return out;
    },
  },
  length: { min: 1, max: 1, run: ([v]) => (v === null ? null : [...toStr(v)].length) },
  contains: {
    min: 2, max: 2,
    run: ([s, sub]) => (s === null || sub === null ? null : toStr(s).includes(toStr(sub))),
  },
  lower: { min: 1, max: 1, run: ([v]) => (v === null ? null : toStr(v).toLowerCase()) },
  upper: { min: 1, max: 1, run: ([v]) => (v === null ? null : toStr(v).toUpperCase()) },
  trim: { min: 1, max: 1, run: ([v]) => (v === null ? null : toStr(v).trim()) },

  now: { min: 0, max: 0, volatile: 'now', run: (_a, ctx) => ({ k: 'datetime', v: localIso(ctx.now).slice(0, 16) }) },
  today: { min: 0, max: 0, volatile: 'today', run: (_a, ctx) => ({ k: 'date', v: localIso(ctx.now).slice(0, 10) }) },
  dateadd: {
    min: 3, max: 3,
    run: ([d, amount, u]) => {
      if (d === null || amount === null) return null;
      if (!isDateV(d)) return err('TYPE', 'The first argument must be a date');
      if (typeof amount !== 'number' || !Number.isInteger(amount) || Math.abs(amount) > 1_000_000) return err('TYPE', 'The amount must be a whole number');
      const unit = unitOf(u);
      if (typeof unit !== 'string') return unit;
      const ms = dateToMs(d);
      if (unit === 'days') return msToDate(ms + amount * MS.days, d.k);
      if (unit === 'hours') return msToDate(ms + amount * MS.hours, 'datetime');
      if (unit === 'minutes') return msToDate(ms + amount * MS.minutes, 'datetime');
      const base = new Date(ms);
      const total = base.getUTCFullYear() * 12 + base.getUTCMonth() + amount * (unit === 'years' ? 12 : 1);
      const y = Math.floor(total / 12), m = total - y * 12;
      const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      const out = Date.UTC(y, m, Math.min(base.getUTCDate(), lastDay), base.getUTCHours(), base.getUTCMinutes());
      return msToDate(out, d.k);
    },
  },
  datebetween: {
    min: 3, max: 3,
    run: ([a, b, u]) => {
      if (a === null || b === null) return null;
      if (!isDateV(a) || !isDateV(b)) return err('TYPE', 'Two dates are needed');
      const unit = typeof u === 'string' ? u.trim().toLowerCase() : '';
      if (unit !== 'days' && unit !== 'hours' && unit !== 'minutes') return err('TYPE', 'The unit must be "days", "hours" or "minutes"');
      return Math.trunc((dateToMs(b) - dateToMs(a)) / MS[unit]);
    },
  },

  empty: {
    min: 1, max: 1, acceptsErrors: true,
    run: ([v]) => v === null || v === '' || isErr(v),
  },
  tonumber: {
    min: 1, max: 1,
    run: ([v]) => {
      if (v === null) return null;
      if (typeof v === 'number') return v;
      if (typeof v !== 'string') return null;
      const s = v.trim().replace(',', '.');
      if (!/^[+-]?(\d+(\.\d+)?|\.\d+)$/.test(s)) return null;
      const n = Number(s);
      return Number.isFinite(n) ? n : null;
    },
  },
  tostring: { min: 1, max: 1, run: ([v]) => toStr(v) },
};

function unary(n: Value, f: (x: number) => number): Value {
  const x = num(n);
  return x === null || isErr(x) ? x : finite(f(x));
}
function binary(a: Value, b: Value, f: (x: number, y: number) => number): Value {
  const x = num(a), y = num(b);
  if (isErr(x)) return x;
  if (isErr(y)) return y;
  return x === null || y === null ? null : finite(f(x, y));
}
function agg(args: Value[], f: (xs: number[]) => number, empty: number | null = null): Value {
  const xs = numbers(args);
  if (isErr(xs)) return xs;
  return xs.length === 0 ? empty : finite(f(xs));
}
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

export const FUNCTION_NAMES: ReadonlySet<string> = new Set(Object.keys(FUNCTIONS));

export function arityOf(name: string): { min: number; max: number } | undefined {
  const f = FUNCTIONS[name];
  return f ? { min: f.min, max: f.max } : undefined;
}

export function getFunction(name: string): Fn | undefined {
  return Object.prototype.hasOwnProperty.call(FUNCTIONS, name) ? FUNCTIONS[name] : undefined;
}
