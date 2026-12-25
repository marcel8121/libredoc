// LibreDoc (AGPL-3.0).
import { PropertyType } from "./types/base.types";

const URL_SCHEMES = ["http", "https", "mailto", "tel"];

/** Accepts "1.234,56", "1,234.56", "1 000" and "12 €". A single dot or comma is the decimal sign. */
export function parseTypedNumber(input: string): number | null {
  let s = input.replace(/[\s\u00a0\u202f€$£%]/g, "");
  if (/[.,].*[.,]/.test(s)) {
    const decimal = s.lastIndexOf(".") > s.lastIndexOf(",") ? "." : ",";
    const both = s.includes(".") && s.includes(",");
    const whole = both ? s.slice(0, s.lastIndexOf(decimal)) : s;
    const group = both ? (decimal === "." ? "," : ".") : decimal;
    if (!new RegExp(`^[+-]?\\d{1,3}(\\${group}\\d{3})+$`).test(whole)) return null;
    s = whole.split(group).join("") + (both ? `.${s.slice(s.lastIndexOf(decimal) + 1)}` : "");
  } else s = s.replace(",", ".");
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Null means that the server would refuse the value. */
export function parseTyped(type: PropertyType, input: string): string | number | null {
  const text = input.trim();
  if (type === "number") return parseTypedNumber(text);
  if (type === "email") return /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(text) ? text : null;
  if (type === "url") {
    const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(text)?.[1].toLowerCase();
    return text.startsWith("//") || (scheme && !URL_SCHEMES.includes(scheme)) ? null : text;
  }
  return input;
}
