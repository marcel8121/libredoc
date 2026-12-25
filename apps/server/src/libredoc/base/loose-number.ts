// LibreDoc (AGPL-3.0).
/** Reads German and English notation. "1.234" is ambiguous and means 1234 unless told otherwise. */
export function parseLooseNumber(raw: string, dotIsDecimal = false): number | null {
  let s = raw.trim().replace(/\u00A0/g, ' ');
  if (!s || s.length > 24 || s.startsWith('+')) return null;
  const negative = s.startsWith('-');
  if (negative) s = s.slice(1);
  if (/\s/.test(s)) {
    if (!/^\d{1,3}( \d{3})+([.,]\d+)?$/.test(s)) return null;
    s = s.replace(/ /g, '');
  }
  if (!/^[\d.,]+$/.test(s) || /^0\d/.test(s)) return null;
  const dots = (s.match(/\./g) ?? []).length;
  const commas = (s.match(/,/g) ?? []).length;
  let normalized: string | null = null;
  if (dots && commas) {
    const dec = s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : ',';
    const thou = dec === '.' ? ',' : '.';
    const [int, frac] = [s.slice(0, s.lastIndexOf(dec)), s.slice(s.lastIndexOf(dec) + 1)];
    const group = new RegExp(`^\\d{1,3}(\\${thou}\\d{3})+$`);
    if (group.test(int) && /^\d+$/.test(frac)) normalized = int.split(thou).join('') + '.' + frac;
  } else if (commas) {
    if (commas > 1) normalized = /^\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : null;
    else normalized = /^\d+,\d+$/.test(s) ? s.replace(',', '.') : null;
  } else if (dots) {
    if (dots > 1) normalized = /^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, '') : null;
    else if (!dotIsDecimal && /^[1-9]\d{0,2}\.\d{3}$/.test(s)) normalized = s.replace('.', '');
    else normalized = /^\d+\.\d+$/.test(s) ? s : null;
  } else normalized = /^\d+$/.test(s) ? s : null;
  if (normalized === null) return null;
  const n = Number(normalized) * (negative ? -1 : 1);
  return Number.isFinite(n) && Math.abs(n) <= 1e15 ? n : null;
}

/** Decides from the whole column what a single dot means. */
export function numberParserFor(column: string[]) {
  const dotIsDecimal =
    column.some((v) => /^\s*-?(0\.\d+|\d+\.(\d{1,2}|\d{4,})|\d{4,}\.\d+)\s*$/.test(v)) &&
    !column.some((v) => /^\s*-?\d+,\d+\s*$/.test(v) || /\d\.\d{3}[.,]\d/.test(v));
  return (text: string) => parseLooseNumber(text, dotIsDecimal);
}
