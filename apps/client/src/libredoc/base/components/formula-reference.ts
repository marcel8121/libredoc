// LibreDoc (AGPL-3.0).
export interface FormulaFnDoc {
  insert: string;
  signature: string;
  description: string;
}

export const FORMULA_REFERENCE: { group: string; items: FormulaFnDoc[] }[] = [
  {
    group: "Logic",
    items: [
      { insert: 'if(, , )', signature: "if(condition, then, else)", description: "Chooses between two values" },
      { insert: "and(, )", signature: "and(a, b, …)", description: "True if all are true" },
      { insert: "or(, )", signature: "or(a, b, …)", description: "True if one is true" },
      { insert: "empty()", signature: "empty(value)", description: "True if empty or an error" },
    ],
  },
  {
    group: "Math",
    items: [
      { insert: "round(, 0)", signature: "round(number, places)", description: "Rounds a number" },
      { insert: "floor()", signature: "floor(number)", description: "Rounds down" },
      { insert: "ceil()", signature: "ceil(number)", description: "Rounds up" },
      { insert: "abs()", signature: "abs(number)", description: "Absolute value" },
      { insert: "min(, )", signature: "min(a, b, …)", description: "Smallest value" },
      { insert: "max(, )", signature: "max(a, b, …)", description: "Largest value" },
      { insert: "sum(, )", signature: "sum(a, b, …)", description: "Sum" },
      { insert: "mean(, )", signature: "mean(a, b, …)", description: "Average (also average)" },
      { insert: "median(, )", signature: "median(a, b, …)", description: "Middle value" },
      { insert: "mod(, )", signature: "mod(a, b)", description: "Remainder" },
      { insert: "pow(, )", signature: "pow(base, exponent)", description: "Power" },
      { insert: "sqrt()", signature: "sqrt(number)", description: "Square root" },
      { insert: "add(, )", signature: "add(a, b)", description: "a + b" },
      { insert: "subtract(, )", signature: "subtract(a, b)", description: "a − b" },
      { insert: "multiply(, )", signature: "multiply(a, b)", description: "a × b" },
      { insert: "divide(, )", signature: "divide(a, b)", description: "a ÷ b" },
    ],
  },
  {
    group: "Text",
    items: [
      { insert: "concat(, )", signature: "concat(a, b, …)", description: "Joins text" },
      { insert: "length()", signature: "length(text)", description: "Number of characters" },
      { insert: "contains(, )", signature: "contains(text, part)", description: "True if text contains part" },
      { insert: "lower()", signature: "lower(text)", description: "Lowercase" },
      { insert: "upper()", signature: "upper(text)", description: "Uppercase" },
      { insert: "trim()", signature: "trim(text)", description: "Removes spaces at both ends" },
    ],
  },
  {
    group: "Date",
    items: [
      { insert: "today()", signature: "today()", description: "Today (updated hourly)" },
      { insert: "now()", signature: "now()", description: "Now (updated hourly)" },
      { insert: 'dateAdd(, 1, "days")', signature: 'dateAdd(date, amount, "days")', description: "Adds days, hours, minutes, months or years" },
      { insert: 'dateBetween(, , "days")', signature: 'dateBetween(a, b, "days")', description: "Difference in days, hours or minutes" },
    ],
  },
  {
    group: "Conversion",
    items: [
      { insert: "toNumber()", signature: "toNumber(value)", description: "Text to number" },
      { insert: "toString()", signature: "toString(value)", description: "Value to text" },
    ],
  },
];

export const FORMULA_READABLE = new Set([
  "text", "longText", "url", "email", "number", "checkbox", "select", "status", "multiSelect", "date", "createdAt", "updatedAt", "formula",
]);
