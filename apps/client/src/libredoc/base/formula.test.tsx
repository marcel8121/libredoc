import { MantineProvider } from "@mantine/core";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { FormulaValue } from "./components/cells/formula-value";
import { FormulaModal } from "./components/formula-modal";
import { FORMULA_READABLE, FORMULA_REFERENCE } from "./components/formula-reference";
import { applyView, cellText, formulaText } from "./base.utils";
import type { IBaseProperty, IBaseRow } from "./types/base.types";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: "de-DE" } }) }));

beforeAll(() => {
  // jsdom kennt document.fonts nicht (wird vom automatisch wachsenden Textfeld gebraucht)
  (document as any).fonts ??= { addEventListener() {}, removeEventListener() {} };
  window.matchMedia ??= (media) =>
    ({ media, matches: false, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false }) as MediaQueryList;
});

const f = (typeOptions: IBaseProperty["typeOptions"] = { source: "1" }): IBaseProperty => ({ id: "f", name: "Summe", type: "formula", position: "a", typeOptions, isPrimary: false });
const wrap = (ui: React.ReactNode) => render(<MantineProvider>{ui}</MantineProvider>);

describe("FormulaValue", () => {
  it("Zahl mit Format, Text, Ja/Nein, Datum", () => {
    const cell = (ui: React.ReactNode) => <MantineProvider><div data-testid="cell">{ui}</div></MantineProvider>;
    const text = () => screen.getByTestId("cell").textContent;
    const { container, rerender } = render(cell(<FormulaValue prop={f({ source: "1", resultFormat: { format: "separators", decimals: 2 } })} value={1234.5} locale="de-DE" />));
    expect(text()).toBe("1.234,50");
    rerender(cell(<FormulaValue prop={f()} value="Hallo" />));
    expect(text()).toBe("Hallo");
    rerender(cell(<FormulaValue prop={f()} value={{ start: "2026-12-24" }} locale="de-DE" />));
    expect(text()).toBe("24.12.2026");
    rerender(cell(<FormulaValue prop={f()} value={true} />));
    expect((container.querySelector("input[type=checkbox]") as HTMLInputElement).checked).toBe(true);
    expect((container.querySelector("input[type=checkbox]") as HTMLInputElement).disabled).toBe(true);
  });
  it("Fehler als #ERROR mit Erklaerung, nie als Rohwert", () => {
    wrap(<FormulaValue prop={f()} value={{ err: "DIV_BY_ZERO" }} />);
    const el = screen.getByText("#ERROR");
    expect(el.getAttribute("title")).toBe("Division by zero");
  });
  it("leer zeigt nichts", () => {
    wrap(<div data-testid="cell"><FormulaValue prop={f()} value={undefined} /></div>);
    expect(screen.getByTestId("cell").textContent).toBe("");
  });
});

describe("Formelwerte in Suche und Sortierung", () => {
  it("Text der Werte", () => {
    expect(formulaText(3)).toBe("3");
    expect(formulaText("x")).toBe("x");
    expect(formulaText(true)).toBe("✓");
    expect(formulaText({ start: "2026-01-02" })).toBe("2026-01-02");
    expect(formulaText({ err: "TYPE" })).toBe("");
    expect(cellText(f(), 5)).toBe("5");
  });
  it("Zahlen werden als Zahlen sortiert", () => {
    const rows = [10, 9, 100].map((n, i) => ({ id: String(i), cells: { f: n }, position: String(i), createdAt: "", updatedAt: "", creatorId: null, lastUpdatedById: null })) as IBaseRow[];
    const sorted = applyView(rows, [f()], { sorts: [{ propertyId: "f", direction: "asc" }] }, "").map((r) => r.cells.f);
    expect(sorted).toEqual([9, 10, 100]);
  });
});

describe("Formel-Editor", () => {
  const properties: IBaseProperty[] = [
    { id: "n", name: "Name", type: "text", position: "a", typeOptions: null, isPrimary: true },
    { id: "p", name: "Preis", type: "number", position: "b", typeOptions: null, isPrimary: false },
    { id: "w", name: "Wer", type: "person", position: "c", typeOptions: { multiple: false }, isPrimary: false },
  ];
  it("sendet nur Text und Ergebnisformat und meldet Serverfehler lesbar", async () => {
    const saveFormula = vi.fn().mockRejectedValueOnce({ response: { data: { message: "Unknown property \"X\" (at character 6)" } } }).mockResolvedValueOnce(undefined);
    const onClose = vi.fn();
    wrap(<FormulaModal opened onClose={onClose} properties={properties} actions={{ saveFormula } as any} />);
    const area = screen.getByLabelText("Formula", { selector: "textarea" }) as HTMLTextAreaElement;
    fireEvent.change(area, { target: { value: 'prop("X") * 2' } });
    fireEvent.click(screen.getByText("Save"));
    expect(await screen.findByText(/Unknown property/)).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.change(area, { target: { value: 'prop("Preis") * 2' } });
    fireEvent.click(screen.getByText("Save"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(saveFormula).toHaveBeenLastCalledWith(null, { name: "Formula", typeOptions: { source: 'prop("Preis") * 2', resultFormat: null } });
  });
  it("Speichern ist ohne Formeltext nicht moeglich", () => {
    wrap(<FormulaModal opened onClose={() => {}} properties={properties} actions={{ saveFormula: vi.fn() } as any} />);
    expect((screen.getByText("Save").closest("button") as HTMLButtonElement).disabled).toBe(true);
  });
  it("bei Bearbeitung: Formeltext vorbelegt", () => {
    wrap(<FormulaModal opened onClose={() => {}} prop={f({ source: 'prop("Preis") + 1' })} properties={properties} actions={{ saveFormula: vi.fn() } as any} />);
    expect((screen.getByLabelText("Formula", { selector: "textarea" }) as HTMLTextAreaElement).value).toBe('prop("Preis") + 1');
  });
});

describe("Hilfe", () => {
  it("Personen und Systemfeld 'von' sind in Formeln nicht lesbar", () => {
    expect(FORMULA_READABLE.has("person")).toBe(false);
    expect(FORMULA_READABLE.has("lastEditedBy")).toBe(false);
    expect(FORMULA_READABLE.has("number")).toBe(true);
    expect(FORMULA_READABLE.has("formula")).toBe(true);
  });
  it("alle Funktionen der Hilfe haben Einfuegetext, Signatur und Beschreibung", () => {
    const all = FORMULA_REFERENCE.flatMap((g) => g.items);
    expect(all.length).toBeGreaterThanOrEqual(30);
    for (const i of all) expect(i.insert && i.signature && i.description).toBeTruthy();
  });
});
