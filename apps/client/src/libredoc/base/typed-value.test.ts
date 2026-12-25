import { describe, expect, it } from "vitest";
import { parseTyped, parseTypedNumber } from "./typed-value";

describe("typed cell values", () => {
  it("reads usual notations", () => {
    for (const [text, n] of [["1.234,56", 1234.56], ["1,234.56", 1234.56], ["1 000", 1000], ["12 €", 12], ["1,5", 1.5], ["1.5", 1.5], ["1.000.000", 1000000], ["-3", -3]] as const) {
      expect(parseTypedNumber(text)).toBe(n);
    }
  });

  it("reports what is not a number instead of clearing the cell", () => {
    for (const text of ["abc", "1.2.3", "12x", "1,23,4", "-"]) expect(parseTypedNumber(text)).toBeNull();
  });

  it("checks addresses", () => {
    expect(parseTyped("email", "a@b.de")).toBe("a@b.de");
    expect(parseTyped("email", "a@b")).toBeNull();
    expect(parseTyped("url", "example.org/x")).toBe("example.org/x");
    expect(parseTyped("url", "javascript:alert(1)")).toBeNull();
  });
});
