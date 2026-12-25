import { localIso } from './formula.functions';
import { parseFormula, printFormula, resolveNames, tokenize } from './formula.parser';
import { evaluate, toCell } from './formula.eval';
import { computeRowFormulas, compileFormula, PropInfo } from './formula.compile';
import { FormulaError, LIMITS, Value } from './formula.types';

const NOW = new Date('2026-12-15T20:30:45.123Z');
const run = (src: string, props: Record<string, Value> = {}): Value => {
  const ids = new Map(Object.keys(props).map((n) => [n.toLowerCase(), 'id_' + n]));
  const { ast } = resolveNames(parseFormula(src), ids);
  return evaluate(ast, { now: NOW, prop: (id) => props[id.slice(3)] ?? null }).value;
};
const D = (v: string): Value => ({ k: v.length > 10 ? 'datetime' : 'date', v }) as Value;

describe('Parser', () => {
  it('precedence: multiplication before addition, comparison, logical', () => {
    expect(run('2 + 3 * 4')).toBe(14);
    expect(run('(2 + 3) * 4')).toBe(20);
    expect(run('10 - 2 - 3')).toBe(5);
    expect(run('2 * 3 % 4')).toBe(2);
    expect(run('-2 * 3')).toBe(-6);
    expect(run('1 < 2 && 2 < 3')).toBe(true);
    expect(run('1 > 2 || 3 > 2')).toBe(true);
    expect(run('!(1 > 2)')).toBe(true);
    expect(run('true || false && false')).toBe(true);
  });
  it('numbers, text with escapes, booleans, null', () => {
    expect(run('1.5 + 1')).toBe(2.5);
    expect(run('"a\\"b\\\\c\\n"')).toBe('a"b\\c\n');
    expect(run('TRUE')).toBe(true);
    expect(run('Null')).toBeNull();
  });
  it('function names case-insensitively', () => {
    expect(run('ROUND(2.567, 1)')).toBe(2.6);
    expect(run('DateAdd(today(), 1, "days")')).toEqual(D('2026-12-16'));
  });
  it.each([
    ['', 'empty'], ['1 +', 'ends too early'], ['(1', 'Expected'], ['1 2', 'Unexpected'], ['foo(1)', 'Unknown function'],
    ['bar', 'Unknown word'], ['prop(1)', 'prop\\(\\) needs'], ['prop("a", "b")', 'prop\\(\\) needs'], ['if(1, 2)', 'if\\(\\) needs'],
    ['round()', 'argument'], ['now(1)', 'argument'], ['"offen', 'not closed'], ['1 ? 2', 'Unexpected character'], ['"a\\q"', 'escape'],
    ['and()', 'at least one'], ['1 = 2', 'Unexpected character'], ['a.b', 'Unexpected'], ['$x', 'Unexpected character'],
  ])('Fehler bei %j', (src, part) => {
    expect(() => parseFormula(src)).toThrow(FormulaError);
    expect(() => parseFormula(src)).toThrow(new RegExp(part, 'i'));
  });
  it('errors carry the position in the text', () => {
    try {
      parseFormula('1 + $');
      throw new Error('kein Fehler');
    } catch (e) {
      expect((e as FormulaError).pos).toBe(4);
    }
  });
  it('names from the prototype chain are not functions', () => {
    for (const n of ['constructor', '__proto__', 'hasOwnProperty', 'valueOf', 'isPrototypeOf']) {
      expect(() => parseFormula(`${n}(1)`)).toThrow(/Unknown function/);
    }
  });
  it('property names such as __proto__ are just names', () => {
    expect(() => resolveNames(parseFormula('prop("__proto__")'), new Map())).toThrow(/Unknown property/);
    const r = resolveNames(parseFormula('prop("constructor")'), new Map([['constructor', 'p1']]));
    expect(r.dependencies).toEqual(['p1']);
  });
});

describe('Grenzen (Missbrauch)', () => {
  it('text too long, too deep, too many nodes and arguments', () => {
    expect(() => parseFormula('1+'.repeat(LIMITS.maxSource) + '1')).toThrow(/too long/);
    expect(() => parseFormula('('.repeat(500) + '1' + ')'.repeat(500))).toThrow(/nested too deeply|too complex/);
    expect(() => parseFormula('-'.repeat(500) + '1')).toThrow(/nested too deeply|too complex/);
    expect(() => parseFormula('!'.repeat(500) + 'true')).toThrow(/nested too deeply|too complex/);
    expect(() => parseFormula(Array.from({ length: 500 }, () => '1').join('+'))).toThrow(/too complex/);
    expect(() => parseFormula('sum(' + Array.from({ length: 60 }, () => '1').join(',') + ')')).toThrow(/Too many arguments|argument/);
  });
  it('sehr langer Text in der Formel', () => {
    expect(() => parseFormula('"' + 'x'.repeat(20000) + '"')).toThrow(/too long/);
  });
  it('a result text that is too long becomes an error value, not a crash', () => {
    const long = { a: 'x'.repeat(900) };
    const v = run('concat(' + Array.from({ length: 15 }, () => 'prop("a")').join(',') + ')', long);
    expect(v).toMatchObject({ err: 'LIMIT' });
    expect(run('prop("a") + prop("a") + prop("a") + prop("a") + prop("a") + prop("a") + prop("a") + prop("a") + prop("a") + prop("a") + prop("a") + prop("a")', long)).toMatchObject({ err: 'LIMIT' });
    expect(typeof run('concat(prop("a"), prop("a"))', long)).toBe('string');
  });
  it('control characters are not code', () => {
    expect(() => tokenize('1 +\u0000 2')).toThrow(/Unexpected character/);
  });
});

describe('Rechnen', () => {
  it('arithmetic, floating point is cleaned up', () => {
    expect(toCell(run('0.1 + 0.2'))).toBe(0.3);
    expect(toCell(run('1.1 * 3'))).toBe(3.3);
    expect(run('7 % 3')).toBe(1);
    expect(run('10 / 4')).toBe(2.5);
    expect(run('1 / 3 * 3')).toBe(1);
  });
  it('division by zero is an error value', () => {
    for (const f of ['1 / 0', '1 % 0', 'divide(1, 0)', 'mod(1, 0)']) expect(run(f)).toMatchObject({ err: 'DIV_BY_ZERO' });
  });
  it('empty values propagate', () => {
    expect(run('prop("a") + 1', { a: null })).toBeNull();
    expect(run('prop("a") * 2', { a: null })).toBeNull();
    expect(run('-prop("a")', { a: null })).toBeNull();
    expect(run('round(prop("a"))', { a: null })).toBeNull();
  });
  it('text plus number concatenates, otherwise numbers only', () => {
    expect(run('"Nr. " + 5')).toBe('Nr. 5');
    expect(run('5 + " Stueck"')).toBe('5 Stueck');
    expect(run('"a" + null')).toBe('a');
    expect(run('"a" - 1')).toMatchObject({ err: 'TYPE' });
    expect(run('true + 1')).toMatchObject({ err: 'TYPE' });
  });
  it('infinite and invalid results give errors instead of Infinity', () => {
    expect(run('pow(10, 1000)')).toMatchObject({ err: 'TYPE' });
    expect(run('sqrt(-1)')).toMatchObject({ err: 'TYPE' });
    expect(run(Array.from({ length: 40 }, () => '9999999999999').join(' * '))).toMatchObject({ err: 'TYPE' });
  });
  it('errors are passed on', () => {
    expect(run('(1 / 0) + 1')).toMatchObject({ err: 'DIV_BY_ZERO' });
    expect(run('round(1 / 0)')).toMatchObject({ err: 'DIV_BY_ZERO' });
    expect(run('if(1 / 0 > 1, 1, 2)')).toMatchObject({ err: 'DIV_BY_ZERO' });
  });
});

describe('comparisons and logic', () => {
  it('equality: same type, null, date', () => {
    expect(run('1 == 1')).toBe(true);
    expect(run('"a" == "a"')).toBe(true);
    expect(run('1 == "1"')).toBe(false);
    expect(run('null == null')).toBe(true);
    expect(run('prop("a") != 1', { a: null })).toBe(true);
    expect(run('today() == dateAdd(today(), 0, "days")')).toBe(true);
  });
  it('ordering: numbers, text, date; null and mixed types are false', () => {
    expect(run('2 > 1')).toBe(true);
    expect(run('"b" > "a"')).toBe(true);
    expect(run('dateAdd(today(), 1, "days") > today()')).toBe(true);
    expect(run('prop("a") > 1', { a: null })).toBe(false);
    expect(run('1 < "2"')).toBe(false);
  });
  it('if() evaluates only the chosen branch', () => {
    expect(run('if(true, 1, 1 / 0)')).toBe(1);
    expect(run('if(false, 1 / 0, 2)')).toBe(2);
    expect(run('if(null, 1, 2)')).toBe(2);
    expect(run('if(1, 2, 3)')).toMatchObject({ err: 'TYPE' });
  });
  it('and/or: function and operator, null rules', () => {
    expect(run('and(true, true, true)')).toBe(true);
    expect(run('and(true, false)')).toBe(false);
    expect(run('and(true, null)')).toBeNull();
    expect(run('and(false, null)')).toBe(false);
    expect(run('or(false, true)')).toBe(true);
    expect(run('or(false, null)')).toBe(false);
    expect(run('true && null')).toBeNull();
    expect(run('and(1, true)')).toMatchObject({ err: 'TYPE' });
    expect(run('!null')).toBeNull();
    expect(run('!1')).toMatchObject({ err: 'TYPE' });
  });
});

describe('Funktionen', () => {
  it('Mathematik', () => {
    expect(run('round(2.5)')).toBe(3);
    expect(run('round(-2.5)')).toBe(-3);
    expect(run('round(0.1 + 0.2 - 0.3, 2)')).toBe(0);
    expect(run('round(-0.4)')).toBe(0);
    expect(run('round(100000000000000 * 10000000, 2)')).toBe(1e21);
    expect(run('round(1.005, 2)')).toBe(1.01);
    expect(run('round(1234.5678, 2)')).toBe(1234.57);
    expect(run('round(1, 11)')).toMatchObject({ err: 'TYPE' });
    expect(run('floor(-1.5)')).toBe(-2);
    expect(run('ceil(1.2)')).toBe(2);
    expect(run('abs(-3)')).toBe(3);
    expect(run('min(3, 1, 2)')).toBe(1);
    expect(run('max(3, 1, 2)')).toBe(3);
    expect(run('mod(7, 3)')).toBe(1);
    expect(run('add(1, 2)')).toBe(3);
    expect(run('subtract(5, 2)')).toBe(3);
    expect(run('multiply(3, 4)')).toBe(12);
    expect(run('divide(9, 3)')).toBe(3);
    expect(run('pow(2, 10)')).toBe(1024);
    expect(run('sqrt(16)')).toBe(4);
    expect(run('sum(1, 2, 3)')).toBe(6);
    expect(run('sum(null, null)')).toBe(0);
    expect(run('mean(2, 4)')).toBe(3);
    expect(run('average(1, 2, 3, 4)')).toBe(2.5);
    expect(run('median(5, 1, 3)')).toBe(3);
    expect(run('median(4, 1, 3, 2)')).toBe(2.5);
    expect(run('mean(null)')).toBeNull();
    expect(run('sum(1, "a")')).toMatchObject({ err: 'TYPE' });
  });
  it('Text', () => {
    expect(run('concat("a", 1, true, null, "b")')).toBe('a1trueb');
    expect(run('length("Aepfel")')).toBe(6);
    expect(run('length(null)')).toBeNull();
    expect(run('contains("Haushalt", "halt")')).toBe(true);
    expect(run('contains("a", null)')).toBeNull();
    expect(run('lower("ÄBC")')).toBe('äbc');
    expect(run('upper("abc")')).toBe('ABC');
    expect(run('trim("  x \\n")')).toBe('x');
  });
  it('Datum', () => {
    expect(run('today()')).toEqual(D('2026-12-15'));
    expect(run('now()')).toEqual(D('2026-12-15T20:30'));
    expect(run('dateAdd(today(), 10, "days")')).toEqual(D('2026-12-25'));
    expect(run('dateAdd(today(), -15, "days")')).toEqual(D('2026-11-30'));
    expect(run('dateAdd(today(), 1, "months")')).toEqual(D('2027-01-15'));
    expect(run('dateAdd(today(), 1, "years")')).toEqual(D('2027-12-15'));
    expect(run('dateAdd(prop("d"), 1, "months")', { d: D('2026-01-31') })).toEqual(D('2026-02-28'));
    expect(run('dateAdd(prop("d"), 1, "years")', { d: D('2024-02-29') })).toEqual(D('2025-02-28'));
    expect(run('dateAdd(today(), 90, "minutes")')).toEqual(D('2026-12-15T01:30'));
    expect(run('dateAdd(now(), 2, "hours")')).toEqual(D('2026-12-15T22:30'));
    expect(run('dateBetween(today(), dateAdd(today(), 10, "days"), "days")')).toBe(10);
    expect(run('dateBetween(dateAdd(today(), 10, "days"), today(), "days")')).toBe(-10);
    expect(run('dateBetween(prop("a"), prop("b"), "hours")', { a: D('2026-01-01T08:00'), b: D('2026-01-01T20:30') })).toBe(12);
    expect(run('dateBetween(prop("a"), prop("b"), "minutes")', { a: D('2026-01-01T08:00'), b: D('2026-01-01T08:45') })).toBe(45);
  });
  it('date: errors and limits', () => {
    expect(run('dateAdd(today(), 1, "weeks")')).toMatchObject({ err: 'TYPE' });
    expect(run('dateAdd("x", 1, "days")')).toMatchObject({ err: 'TYPE' });
    expect(run('dateAdd(today(), 1.5, "days")')).toMatchObject({ err: 'TYPE' });
    expect(run('dateAdd(today(), 99999999, "days")')).toMatchObject({ err: 'TYPE' });
    expect(run('dateAdd(today(), 999999, "years")')).toMatchObject({ err: 'DATE' });
    expect(run('dateBetween(today(), 5, "days")')).toMatchObject({ err: 'TYPE' });
    expect(run('dateBetween(today(), today(), "months")')).toMatchObject({ err: 'TYPE' });
    expect(run('dateAdd(null, 1, "days")')).toBeNull();
  });
  it('empty, toNumber, toString', () => {
    expect(run('empty(null)')).toBe(true);
    expect(run('empty("")')).toBe(true);
    expect(run('empty("x")')).toBe(false);
    expect(run('empty(0)')).toBe(false);
    expect(run('empty(1 / 0)')).toBe(true);
    expect(run('toNumber("12,5")')).toBe(12.5);
    expect(run('toNumber(" 3.5 ")')).toBe(3.5);
    expect(run('toNumber("abc")')).toBeNull();
    expect(run('toNumber("1e5")')).toBeNull();
    expect(run('toNumber(true)')).toBeNull();
    expect(run('toString(12)')).toBe('12');
    expect(run('toString(null)')).toBe('');
    expect(run('toString(today())')).toBe('2026-12-15');
  });
});

describe('text output and round trip', () => {
  it('prints tiny numbers so that they can be read again', () => {
    const printed = printFormula(parseFormula('0.0000001 * 2'), new Map());
    expect(printed).toBe('0.0000001 * 2');
    expect(() => parseFormula(printed)).not.toThrow();
  });

  const names = new Map([['p1', 'Preis'], ['p2', 'Menge "Stk"']]);
  const ids = new Map([['preis', 'p1'], ['menge "stk"', 'p2']]);
  it.each([
    'prop("Preis") * prop("Menge \\"Stk\\"") + 1',
    '(1 + 2) * 3',
    '1 + 2 * 3',
    '10 - (2 - 3)',
    '-(1 + 2)',
    '!(true && false) || true',
    'if(prop("Preis") > 10 && !empty(prop("Preis")), "teuer", "guenstig")',
    'dateBetween(today(), dateAdd(today(), 3, "days"), "days")',
    '(1 == 2) == false',
    'and(true)',
  ])('%s', (src) => {
    const { ast } = resolveNames(parseFormula(src), ids);
    const printed = printFormula(ast, names);
    const again = resolveNames(parseFormula(printed), ids).ast;
    expect(again).toEqual(ast);
  });
  it('shows current names after renaming', () => {
    const { ast } = resolveNames(parseFormula('prop("Preis") + 1'), ids);
    expect(printFormula(ast, new Map([['p1', 'Netto']]))).toBe('prop("Netto") + 1');
  });
});

describe('Ergebnis als Zellwert', () => {
  it('Formen', () => {
    expect(toCell(null)).toBeNull();
    expect(toCell(3)).toBe(3);
    expect(toCell('x')).toBe('x');
    expect(toCell(false)).toBe(false);
    expect(toCell({ k: 'date', v: '2026-01-01' })).toEqual({ start: '2026-01-01' });
    expect(toCell({ err: 'DIV_BY_ZERO', msg: 'x' })).toEqual({ err: 'DIV_BY_ZERO' });
    expect(toCell(Infinity)).toBeNull();
  });
});

const P = (id: string, name: string, type: string, typeOptions: unknown = null): PropInfo => ({ id, name, type, typeOptions });
const base: PropInfo[] = [
  P('n', 'Name', 'text'),
  P('price', 'Preis', 'number'),
  P('qty', 'Menge', 'number'),
  P('done', 'Erledigt', 'checkbox'),
  P('st', 'Stand', 'status', { options: [{ id: 'o1', name: 'Offen' }, { id: 'o2', name: 'Fertig' }] }),
  P('tags', 'Tags', 'multiSelect', { options: [{ id: 't1', name: 'a' }, { id: 't2', name: 'b' }] }),
  P('due', 'Frist', 'date'),
  P('due2', 'Frist mit Zeit', 'date', { includeTime: true }),
  P('who', 'Person', 'person', { multiple: false }),
  P('c', 'Angelegt', 'createdAt'),
  P('u', 'Geaendert', 'updatedAt'),
  P('e', 'Bearbeiter', 'lastEditedBy'),
];
const withFormula = (id: string, name: string, source: string, props: PropInfo[] = base): PropInfo => ({
  id, name, type: 'formula', typeOptions: compileFormula(source, props, id),
});
const meta = { createdAt: new Date('2026-01-02T03:04:05Z'), updatedAt: new Date('2026-02-03T04:05:06Z') };

describe('compileFormula', () => {
  it('resolves names (case-insensitive), tracks dependencies', () => {
    const f = compileFormula('prop("preis") * prop(" Menge ")', base, 'f');
    expect(f.dependencies).toEqual(['price', 'qty']);
    expect(f.volatile).toBeNull();
    expect(f.source).toBe('prop("preis") * prop(" Menge ")');
  });
  it('unbekannte Eigenschaft, Selbstbezug', () => {
    expect(() => compileFormula('prop("Gibtsnicht")', base, 'f')).toThrow(/Unknown property/);
    const props = [...base, P('f', 'Formel', 'number')];
    expect(() => compileFormula('prop("Formel") + 1', props, 'f')).toThrow(/refer to itself/);
  });
  it('people and "changed by" are not readable, select, status, date and system times are', () => {
    expect(() => compileFormula('prop("Person")', base, 'f')).toThrow(/cannot be used/);
    expect(() => compileFormula('prop("Bearbeiter")', base, 'f')).toThrow(/cannot be used/);
    for (const n of ['Stand', 'Tags', 'Frist', 'Angelegt', 'Geaendert', 'Erledigt', 'Name']) {
      expect(() => compileFormula(`prop("${n}")`, base, 'f')).not.toThrow();
    }
  });
  it('cycles are detected, also across several formulas', () => {
    const a = withFormula('fa', 'A', 'prop("Preis")');
    const b = withFormula('fb', 'B', 'prop("A") + 1', [...base, a]);
    const props = [...base, a, b];
    expect(() => compileFormula('prop("B") + 1', props, 'fa')).toThrow(/depend on itself/);
    expect(() => compileFormula('prop("A") + prop("B")', [...props, P('fc', 'C', 'number')], 'fc')).not.toThrow();
  });
  it('nesting depth is limited', () => {
    let props = [...base];
    for (let i = 0; i < LIMITS.maxNestedFormulas; i++) {
      props = [...props, withFormula(`f${i}`, `F${i}`, i === 0 ? 'prop("Preis")' : `prop("F${i - 1}") + 1`, props)];
    }
    expect(() => compileFormula(`prop("F${LIMITS.maxNestedFormulas - 1}") + 1`, [...props, P('x', 'X', 'number')], 'x')).toThrow(/nested too deeply/);
  });
  it('volatile (now/today), also through nested formulas', () => {
    expect(compileFormula('today()', base, 'f').volatile).toBe('today');
    expect(compileFormula('now()', base, 'f').volatile).toBe('now');
    expect(compileFormula('if(true, now(), today())', base, 'f').volatile).toBe('now');
    const a = withFormula('fa', 'A', 'dateBetween(today(), prop("Frist"), "days")');
    expect(compileFormula('prop("A") + 1', [...base, a], 'g').volatile).toBe('today');
    expect(compileFormula('1 + 1', base, 'f').volatile).toBeNull();
  });
  it('control characters in text are removed', () => {
    expect(compileFormula('1 + 1\u0000', base, 'f').source).toBe('1 + 1');
  });
});

describe('computeRowFormulas', () => {
  it('calculates, writes results to the cells and does not change the input', () => {
    const f = withFormula('f', 'Summe', 'prop("Preis") * prop("Menge")');
    const cells = { price: 2.5, qty: 4 };
    const r = computeRowFormulas([...base, f], cells, meta, NOW);
    expect(r.cells).toEqual({ price: 2.5, qty: 4, f: 10 });
    expect(cells).toEqual({ price: 2.5, qty: 4 });
  });
  it('an empty result removes the cell, an error is stored as an error value', () => {
    const f = withFormula('f', 'Summe', 'prop("Preis") * prop("Menge")');
    expect(computeRowFormulas([...base, f], { price: 2, f: 99 }, meta, NOW).cells).toEqual({ price: 2 });
    const g = withFormula('g', 'Q', 'prop("Preis") / prop("Menge")');
    expect(computeRowFormulas([...base, g], { price: 2, qty: 0 }, meta, NOW).cells).toEqual({ price: 2, qty: 0, g: { err: 'DIV_BY_ZERO' } });
  });
  it('select, status and multi-select come as names; checkbox as boolean', () => {
    const f = withFormula('f', 'Text', 'concat(prop("Stand"), "/", prop("Tags"), "/", if(prop("Erledigt"), "ja", "nein"))');
    expect(computeRowFormulas([...base, f], { st: 'o2', tags: ['t1', 't2'], done: true }, meta, NOW).cells.f).toBe('Fertig/a, b/ja');
    expect(computeRowFormulas([...base, f], {}, meta, NOW).cells.f).toBe('//nein');
  });
  it('date: with and without time, system times', () => {
    const f = withFormula('f', 'Tage', 'dateBetween(prop("Angelegt"), prop("Geaendert"), "days")');
    expect(computeRowFormulas([...base, f], {}, meta, NOW).cells.f).toBe(32);
    const g = withFormula('g', 'Spaeter', 'dateAdd(prop("Frist"), 7, "days")');
    expect(computeRowFormulas([...base, g], { due: { start: '2026-12-20' } }, meta, NOW).cells.g).toEqual({ start: '2026-12-27' });
    const h = withFormula('h', 'Stunden', 'dateBetween(prop("Frist mit Zeit"), now(), "hours")');
    expect(computeRowFormulas([...base, h], { due2: { start: '2026-12-15T08:00' } }, meta, NOW).cells.h).toBe(12);
  });
  it('verschachtelte Formeln in der richtigen Reihenfolge, unabhaengig von der Eigenschaftsreihenfolge', () => {
    const a = withFormula('fa', 'A', 'prop("Preis") * 2');
    const b = withFormula('fb', 'B', 'prop("A") + 1', [...base, a]);
    const r = computeRowFormulas([...base, b, a], { price: 5 }, meta, NOW);
    expect(r.cells).toMatchObject({ fa: 10, fb: 11 });
  });
  it('stored old formula values are never used as input', () => {
    const a = withFormula('fa', 'A', 'prop("Preis") * 2');
    const r = computeRowFormulas([...base, a], { price: 1, fa: 999 }, meta, NOW);
    expect(r.cells.fa).toBe(2);
  });
  it('deleted property gives an error value instead of a crash', () => {
    const f = withFormula('f', 'Summe', 'prop("Preis") + 1');
    const without = base.filter((p) => p.id !== 'price');
    expect(computeRowFormulas([...without, f], {}, meta, NOW).cells.f).toEqual({ err: 'REF' });
  });
  it('a broken stored formula (changed from outside) does not crash', () => {
    const bad: PropInfo = { id: 'x', name: 'X', type: 'formula', typeOptions: { source: 's', dependencies: [], ast: { t: 'call', fn: '__proto__', args: [] } } };
    expect(() => computeRowFormulas([...base, bad], {}, meta, NOW)).not.toThrow();
    const bad2: PropInfo = { id: 'y', name: 'Y', type: 'formula', typeOptions: { source: 's', dependencies: [], ast: { t: 'op', op: '+', a: null } } };
    expect(() => computeRowFormulas([...base, bad2], {}, meta, NOW)).not.toThrow();
  });
  it('counts evaluation steps for the budget', () => {
    const f = withFormula('f', 'Summe', 'prop("Preis") * prop("Menge") + 1');
    expect(computeRowFormulas([...base, f], { price: 1, qty: 2 }, meta, NOW).nodes).toBeGreaterThan(3);
  });
  it('without formulas: cells unchanged, no work', () => {
    const cells = { price: 1 };
    const r = computeRowFormulas(base, cells, meta, NOW);
    expect(r.cells).toBe(cells);
    expect(r.nodes).toBe(0);
  });
});

describe('server time zone', () => {
  it('uses the wall clock of the server for now() and today()', () => {
    const at = new Date('2026-12-15T23:30:00Z');
    at.getTimezoneOffset = () => -60;
    expect(localIso(at).slice(0, 16)).toBe('2026-12-16T00:30');
  });
});
