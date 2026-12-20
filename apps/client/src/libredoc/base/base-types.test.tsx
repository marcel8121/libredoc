import { MantineProvider } from "@mantine/core";
import { render, screen, fireEvent } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { applyView, cellText, cellValueOf, formatNumber } from "./base.utils";
import { isComputedType, isFixedType, isSingleChoice } from "./property-kinds";
import { BaseCell } from "./components/cells/base-cell";
import { PeopleContext } from "./queries/people";
import type { IBaseProperty, IBaseRow, IPerson } from "./types/base.types";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: "de-DE" } }),
}));
// Die Personenwahl braucht Abfragen; hier nicht Gegenstand
vi.mock("./components/cells/person-picker", () => ({ PersonPicker: () => <div>picker</div> }));
vi.mock("@/components/ui/custom-avatar.tsx", () => ({ CustomAvatar: () => <span data-testid="avatar" /> }));

beforeAll(() => {
  window.matchMedia ??= (media) =>
    ({ media, matches: false, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false }) as MediaQueryList;
});

const P = (id: string, type: IBaseProperty["type"], typeOptions: IBaseProperty["typeOptions"] = null, isPrimary = false): IBaseProperty => ({
  id, name: id, type, position: id, typeOptions, isPrimary,
});
const name = P("n", "text", null, true);
const status = P("st", "status", { options: [{ id: "a", name: "Offen", color: "gray", category: "todo" }, { id: "b", name: "Fertig", color: "green", category: "complete" }] });
const who = P("w", "person", { multiple: true });
const mail = P("m", "email");
const created = P("c", "createdAt");
const editor = P("e", "lastEditedBy");
const props = [name, status, who, mail, created, editor];

const U1 = "0194a1b2-1111-7000-8000-aaaaaaaaaaaa";
const U2 = "0194a1b2-2222-7000-8000-bbbbbbbbbbbb";
const people = new Map<string, IPerson>([
  [U1, { id: U1, name: "Anna Muster", avatarUrl: null, deleted: false, deactivated: false }],
  [U2, { id: U2, name: "Ben Beispiel", avatarUrl: null, deleted: false, deactivated: false }],
]);
const row = (id: string, cells: IBaseRow["cells"], over: Partial<IBaseRow> = {}): IBaseRow => ({
  id, cells, position: id, createdAt: "2026-01-02T03:04:05.000Z", updatedAt: "2026-02-03T04:05:06.000Z", creatorId: null, lastUpdatedById: U2, ...over,
});

describe("Typ-Hilfen", () => {
  it("Systemfelder und Personen sind fest, Status ist Einzelauswahl", () => {
    expect(["createdAt", "updatedAt", "lastEditedBy"].every((t) => isComputedType(t as any))).toBe(true);
    expect(isFixedType("person")).toBe(true);
    expect(isFixedType("email")).toBe(false);
    expect(isSingleChoice("status")).toBe(true);
    expect(isSingleChoice("multiSelect")).toBe(false);
  });
});

describe("Werte aus Zeilendaten", () => {
  const r = row("1", { n: "x" });
  it("Systemfelder kommen aus der Zeile", () => {
    expect(cellValueOf(r, created)).toBe("2026-01-02T03:04:05.000Z");
    expect(cellValueOf(r, editor)).toEqual([U2]);
    expect(cellValueOf(row("2", {}, { lastUpdatedById: null }), editor)).toBeUndefined();
    expect(cellValueOf(r, name)).toBe("x");
  });
  it("Text fuer Suche: Status-Name, Personennamen", () => {
    expect(cellText(status, "b")).toBe("Fertig");
    expect(cellText(who, [U1, U2], people)).toBe("Anna Muster, Ben Beispiel");
    expect(cellText(who, [U1])).toBe("");
  });
});

describe("Ansicht: Filter, Suche, Sortierung", () => {
  const rows = [
    row("1", { n: "A", st: "b", w: [U1] }, { lastUpdatedById: null }),
    row("2", { n: "B", st: "a", w: [U2, U1] }, { lastUpdatedById: U1 }),
    row("3", { n: "C" }, { lastUpdatedById: null }),
  ];
  it("Filter 'ist' auf Person und 'Geaendert von'", () => {
    expect(applyView(rows, props, { filters: [{ propertyId: "w", operator: "is", value: U1 }] }, "", people).map((r) => r.id)).toEqual(["1", "2"]);
    expect(applyView(rows, props, { filters: [{ propertyId: "e", operator: "is", value: U1 }] }, "", people).map((r) => r.id)).toEqual(["2"]);
  });
  it("Filter 'ist leer' auf Person", () => {
    expect(applyView(rows, props, { filters: [{ propertyId: "w", operator: "isEmpty" }] }, "", people).map((r) => r.id)).toEqual(["3"]);
  });
  it("Suche findet Personen nach Namen", () => {
    expect(applyView(rows, props, {}, "ben", people).map((r) => r.id)).toEqual(["2"]);
  });
  it("Status sortiert nach Reihenfolge der Optionen, Leere unten", () => {
    expect(applyView(rows, props, { sorts: [{ propertyId: "st", direction: "asc" }] }, "", people).map((r) => r.id)).toEqual(["2", "1", "3"]);
    expect(applyView(rows, props, { sorts: [{ propertyId: "st", direction: "desc" }] }, "", people).map((r) => r.id)).toEqual(["1", "2", "3"]);
  });
  it("Sortierung nach Erstellt am (Systemfeld)", () => {
    const r2 = [row("x", {}, { createdAt: "2026-05-01T00:00:00.000Z" }), row("y", {}, { createdAt: "2026-01-01T00:00:00.000Z" })];
    expect(applyView(r2, props, { sorts: [{ propertyId: "c", direction: "asc" }] }, "", people).map((r) => r.id)).toEqual(["y", "x"]);
  });
});

describe("Zahlenformat", () => {
  it("einfach, Tausender, Waehrung, Prozent, Nachkommastellen", () => {
    expect(formatNumber(1234.5, null, "de-DE")).toBe("1234,5");
    expect(formatNumber(1234.5, { format: "separators" }, "de-DE")).toBe("1.234,5");
    expect(formatNumber(1234.5, { format: "currency", currency: "EUR" }, "de-DE").replace(/\s/g, " ")).toBe("1.234,50 €");
    expect(formatNumber(12.5, { format: "percent" }, "de-DE")).toBe("12,5 %");
    expect(formatNumber(3, { decimals: 2 }, "de-DE")).toBe("3,00");
  });
  it("ungueltige Waehrung wirft nicht", () => {
    expect(() => formatNumber(1, { format: "currency", currency: "???" }, "de-DE")).not.toThrow();
  });
});

describe("Zellen", () => {
  const actions: any = {};
  const wrap = (ui: React.ReactNode) => render(<MantineProvider><PeopleContext.Provider value={people}>{ui}</PeopleContext.Provider></MantineProvider>);

  it("E-Mail ist ein mailto-Link", () => {
    wrap(<BaseCell prop={mail} value="anna@amt.example.de" editable actions={actions} onChange={() => {}} />);
    const a = screen.getByText("anna@amt.example.de").closest("a")!;
    expect(a.getAttribute("href")).toBe("mailto:anna@amt.example.de");
    expect(a.getAttribute("rel")).toContain("noopener");
  });

  it("Systemfelder sind nie bearbeitbar, auch wenn die Base es ist", () => {
    const onChange = vi.fn();
    wrap(<BaseCell prop={created} value="2026-01-02T03:04:05.000Z" editable actions={actions} onChange={onChange} />);
    expect(document.querySelector("[role=button]")).toBeNull();
    expect(document.querySelector("button, input, textarea")).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("'Geaendert von' zeigt den Namen, geloeschte Konten ohne Namen", () => {
    const withDeleted = new Map(people);
    withDeleted.set(U1, { id: U1, name: null, avatarUrl: null, deleted: true, deactivated: false });
    render(<MantineProvider><PeopleContext.Provider value={withDeleted}><BaseCell prop={editor} value={[U1, U2]} editable actions={actions} onChange={() => {}} /></PeopleContext.Provider></MantineProvider>);
    expect(screen.getByText("Ben Beispiel")).toBeTruthy();
    expect(screen.getByText("Deleted user")).toBeTruthy();
  });

  it("Person: Namen angezeigt, solange nicht geladen nichts Falsches", () => {
    wrap(<BaseCell prop={who} value={[U1]} editable={false} actions={actions} onChange={() => {}} />);
    expect(screen.getByText("Anna Muster")).toBeTruthy();
    render(<MantineProvider><BaseCell prop={who} value={["0194a1b2-3333-7000-8000-cccccccccccc"]} editable={false} actions={actions} onChange={() => {}} /></MantineProvider>);
    expect(screen.queryByText("null")).toBeNull();
  });

  it("Langtext: Tabelle zeigt nur die erste Zeile", () => {
    const lt = P("l", "longText");
    wrap(<BaseCell prop={lt} value={"erste Zeile\nzweite Zeile"} editable={false} actions={actions} onChange={() => {}} />);
    expect(screen.getByText("erste Zeile")).toBeTruthy();
    expect(screen.queryByText(/zweite/)).toBeNull();
  });

  it("Status zeigt die Option", () => {
    wrap(<BaseCell prop={status} value="b" editable={false} actions={actions} onChange={() => {}} />);
    expect(screen.getByText("Fertig")).toBeTruthy();
  });
});
