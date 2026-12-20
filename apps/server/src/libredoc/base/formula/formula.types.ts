// LibreDoc (AGPL-3.0).
export type FormulaAst =
  | { t: 'num'; v: number }
  | { t: 'str'; v: string }
  | { t: 'bool'; v: boolean }
  | { t: 'null' }
  | { t: 'propName'; name: string }
  | { t: 'prop'; id: string }
  | { t: 'op'; op: Op; a: FormulaAst; b?: FormulaAst }
  | { t: 'and'; args: FormulaAst[] }
  | { t: 'or'; args: FormulaAst[] }
  | { t: 'if'; c: FormulaAst; a: FormulaAst; b: FormulaAst }
  | { t: 'call'; fn: string; args: FormulaAst[] };

export type Op = '+' | '-' | '*' | '/' | '%' | '==' | '!=' | '<' | '>' | '<=' | '>=' | 'neg' | 'not';

export type DateV = { k: 'date' | 'datetime'; v: string };
export type ErrCode = 'DIV_BY_ZERO' | 'TYPE' | 'DATE' | 'LIMIT' | 'REF' | 'DEPENDENCY';
export type ErrV = { err: ErrCode; msg?: string };
export type Value = number | string | boolean | null | DateV | ErrV;

export type FormulaCell = number | string | boolean | { start: string } | ErrV;

export const LIMITS = {
  maxSource: 2000,
  maxTokens: 1000,
  maxParseDepth: 40,
  maxNodes: 400,
  maxArgs: 50,
  maxEvalNodes: 20_000,
  maxNestedFormulas: 16,
  maxResultText: 10_000,
  maxIntermediateText: 100_000,
  maxFormulas: 20,
  maxTotalNodes: 20_000_000,
  maxTotalMs: 5000,
} as const;

export class FormulaError extends Error {
  constructor(
    message: string,
    readonly pos?: number,
  ) {
    super(message);
    this.name = 'FormulaError';
  }
}

export const err = (code: ErrCode, msg?: string): ErrV => ({ err: code, ...(msg ? { msg } : {}) });
export const isErr = (v: unknown): v is ErrV =>
  typeof v === 'object' && v !== null && typeof (v as any).err === 'string';
export const isDateV = (v: unknown): v is DateV =>
  typeof v === 'object' && v !== null && ((v as any).k === 'date' || (v as any).k === 'datetime') && typeof (v as any).v === 'string';
