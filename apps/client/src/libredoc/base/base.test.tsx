import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { applyView, cellText, formatDateValue } from "./base.utils";
import { BaseView } from "./components/base-view";
import type { IBase, IBaseProperty, IBaseRow } from "./types/base.types";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) => k.replace(/\{\{(\w+)\}\}/g, (_m, key) => String(o?.[key] ?? "")),
    i18n: { language: "de" },
  }),
}));

// Der Export-Knopf zieht Bereichs-Abfragen und die i18n-Einrichtung nach; hier nicht Gegenstand des Tests (siehe csv.test.tsx)
vi.mock("./queries/card-query", () => ({ useCardSummary: () => ({ data: undefined }), useCardComments: () => ({ data: [] }), useCommentActions: () => ({}), useCardChecklists: () => ({ data: [] }), useChecklistActions: () => ({}), useCardFiles: () => ({ data: [] }), useFileActions: () => ({}) }));
vi.mock("./components/card/files-section", () => ({ FilesSection: () => null }));
vi.mock("./components/card/checklists-section", () => ({ ChecklistsSection: () => null }));
vi.mock("./components/card/comments-section", () => ({ CommentsSection: () => null }));
vi.mock("./components/csv-export-button", () => ({ CsvExportButton: () => null }));

const name: IBaseProperty = { id: "n", name: "Name", type: "text", position: "a", typeOptions: null, isPrimary: true };
const status: IBaseProperty = {
  id: "s", name: "Status", type: "select", position: "b", isPrimary: false,
  typeOptions: { options: [{ id: "o1", name: "Offen", color: "blue" }, { id: "o2", name: "Fertig", color: "green" }] },
};
const due: IBaseProperty = { id: "d", name: "Frist", type: "date", position: "c", typeOptions: null, isPrimary: false };
const num: IBaseProperty = { id: "z", name: "Aufwand", type: "number", position: "d", typeOptions: null, isPrimary: false };
const props = [name, status, due, num];

const row = (id: string, cells: IBaseRow["cells"], position = id): IBaseRow => ({ id, cells, position, createdAt: "", updatedAt: "", creatorId: null, lastUpdatedById: null });
const rows = [
  row("1", { n: "Beta", s: "o1", z: 10, d: { start: "2026-12-20" } }),
  row("2", { n: "alpha", s: "o2", z: 2 }),
  row("3", { n: "Gamma", z: 33, d: { start: "2026-12-01" } }),
  row("4", { n: "Delta", s: "o1" }),
];

describe("Filter, Suche und Sortierung", () => {
  it("filtert nach Auswahl und Text", () => {
    expect(applyView(rows, props, { filters: [{ propertyId: "s", operator: "is", value: "o1" }] }, "").map((r) => r.id)).toEqual(["1", "4"]);
    expect(applyView(rows, props, { filters: [{ propertyId: "s", operator: "isEmpty" }] }, "").map((r) => r.id)).toEqual(["3"]);
    expect(applyView(rows, props, { filters: [{ propertyId: "n", operator: "contains", value: "AL" }] }, "").map((r) => r.id)).toEqual(["2"]);
  });

  it("sucht ueber alle Spalten", () => {
    expect(applyView(rows, props, {}, "fertig").map((r) => r.id)).toEqual(["2"]);
    expect(applyView(rows, props, {}, "  ").length).toBe(4);
  });

  it("sortiert Text ohne Gross-/Kleinschreibung, Zahlen numerisch, Leere immer unten", () => {
    expect(applyView(rows, props, { sorts: [{ propertyId: "n", direction: "asc" }] }, "").map((r) => r.cells.n)).toEqual(["alpha", "Beta", "Delta", "Gamma"]);
    expect(applyView(rows, props, { sorts: [{ propertyId: "z", direction: "asc" }] }, "").map((r) => r.id)).toEqual(["2", "1", "3", "4"]);
    expect(applyView(rows, props, { sorts: [{ propertyId: "z", direction: "desc" }] }, "").map((r) => r.id)).toEqual(["3", "1", "2", "4"]);
  });

  it("ignoriert Filter und Sortierungen unbekannter Spalten", () => {
    expect(applyView(rows, props, { filters: [{ propertyId: "weg", operator: "is", value: "x" }], sorts: [{ propertyId: "weg", direction: "asc" }] }, "").length).toBe(4);
  });
});

describe("Zellwerte als Text", () => {
  it("Auswahl, Datum, Haken", () => {
    expect(cellText(status, "o2")).toBe("Fertig");
    expect(cellText(status, "unbekannt")).toBe("");
    expect(cellText(due, { start: "2026-12-20" })).toBe("2026-12-20");
    expect(cellText({ ...name, type: "checkbox" }, true)).toBe("✓");
    expect(formatDateValue({ start: "2026-12-20T09:30", end: "2026-12-20T11:00" }, "de-DE")).toContain("09:30–11:00");
  });

  it("Text mit HTML bleibt Text", () => {
    expect(cellText(name, "<img src=x onerror=alert(1)>")).toBe("<img src=x onerror=alert(1)>");
  });
});

// ---- Darstellung (Abfragen werden ersetzt) ----
const base: IBase = {
  id: "p1", slugId: "s", title: "Board", icon: null, spaceId: "sp",
  properties: [name, status],
  views: [{ id: "v1", name: "Board", type: "kanban", position: "a", config: { groupByPropertyId: "s" } }, { id: "v2", name: "Tabelle", type: "table", position: "b", config: {} }],
  permissions: { canEdit: false },
};
const actionsStub = vi.hoisted(() => ({}));
vi.mock("./queries/base-query", () => ({
  useBaseQuery: () => ({ data: (globalThis as any).__base, isLoading: false, isError: false }),
  useBaseRowsQuery: () => ({ data: (globalThis as any).__rows }),
  useBaseActions: () => actionsStub,
}));

beforeAll(() => {
  window.matchMedia ??= (media) => ({ media, matches: false, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false }) as MediaQueryList;
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as any;
});

const wrap = (ui: React.ReactNode) =>
  render(<QueryClientProvider client={new QueryClient()}><MantineProvider>{ui}</MantineProvider></QueryClientProvider>);

describe("BaseView", () => {
  it("zeigt das Board mit Spalten und Karten, Leser ohne Bearbeiten-Knoepfe", async () => {
    (globalThis as any).__base = base;
    (globalThis as any).__rows = rows.map((r) => ({ ...r }));
    wrap(<BaseView pageId="p1" editable />);
    await waitFor(() => expect(screen.getByText("Beta")).toBeTruthy());
    expect(screen.getByText("alpha")).toBeTruthy();
    expect(screen.getAllByText("Offen").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "New" })).toBeNull(); // nur lesen: kein "Neu"
  });

  it("stellt gefaehrlichen Zelltext nur als Text dar", async () => {
    (globalThis as any).__base = base;
    (globalThis as any).__rows = [row("9", { n: '<img src=x onerror="alert(1)">', s: "o1" })];
    const { container } = wrap(<BaseView pageId="p1" editable />);
    await waitFor(() => expect(container.textContent).toContain('<img src=x onerror="alert(1)">'));
    expect(container.querySelector("img")).toBeNull();
  });
});

// ---- Barrierefreiheit: Karten ohne Maus verschieben ----
import { fireEvent, within } from "@testing-library/react";
import { KanbanBoard } from "./components/kanban/kanban-board";

describe("Kanban: Bedienung ohne Maus", () => {
  const board = (editable: boolean) => {
    const moveRow = vi.fn();
    const actions: any = { moveRow, addRow: vi.fn(), updateView: vi.fn(), addProperty: vi.fn() };
    const view = base.views[0];
    const data = [
      row("a", { n: "Karte A", s: "o1" }, "a1"),
      row("b", { n: "Karte B", s: "o1" }, "a2"),
      row("c", { n: "Karte C", s: "o2" }, "a3"),
    ];
    const utils = wrap(
      <KanbanBoard base={base} view={view} properties={[name, status]} rows={data} editable={editable} actions={actions} onOpenRow={() => {}} />,
    );
    return { moveRow, ...utils };
  };
  const card = (title: string) => screen.getByText(title).closest("button") as HTMLElement;

  it("Alt+Pfeil rechts verschiebt in die naechste Spalte und kuendigt es an", () => {
    const { moveRow, container } = board(true);
    fireEvent.keyDown(card("Karte A"), { key: "ArrowRight", altKey: true });
    expect(moveRow).toHaveBeenCalledWith("a", { afterRowId: "c" }, { s: "o2" });
    expect(container.querySelector('[role="status"]')?.textContent).toContain("Karte A");
    expect(container.querySelector('[role="status"]')?.textContent).toContain("Fertig");
  });

  it("Alt+Pfeil links in der ersten Spalte tut nichts", () => {
    const { moveRow } = board(true);
    fireEvent.keyDown(card("Karte A"), { key: "ArrowLeft", altKey: true });
    expect(moveRow).not.toHaveBeenCalled();
  });

  it("Alt+Pfeil unten/oben aendert die Reihenfolge in der Spalte", () => {
    const { moveRow } = board(true);
    fireEvent.keyDown(card("Karte A"), { key: "ArrowDown", altKey: true });
    expect(moveRow).toHaveBeenLastCalledWith("a", { afterRowId: "b" }, undefined);
    fireEvent.keyDown(card("Karte B"), { key: "ArrowUp", altKey: true });
    expect(moveRow).toHaveBeenLastCalledWith("b", { beforeRowId: "a" }, undefined);
  });

  it("ohne Alt oder im Lesemodus passiert nichts", () => {
    const edit = board(true);
    fireEvent.keyDown(card("Karte A"), { key: "ArrowRight" });
    expect(edit.moveRow).not.toHaveBeenCalled();
    edit.unmount();
    const ro = board(false);
    fireEvent.keyDown(card("Karte A"), { key: "ArrowRight", altKey: true });
    expect(ro.moveRow).not.toHaveBeenCalled();
  });

  it("jede Karte hat ein Menue mit beschriftetem Knopf; Verschieben-Eintraege nur mit Bearbeitungsrecht", async () => {
    const edit = board(true);
    const btn = screen.getByRole("button", { name: "Card actions for Karte A" });
    expect(btn).toBeTruthy();
    fireEvent.click(btn);
    await waitFor(() => expect(screen.getByText("Move to")).toBeTruthy());
    const item = screen.getAllByRole("menuitem", { hidden: true }).find((el) => el.textContent === "Fertig");
    expect(item).toBeTruthy();
    fireEvent.click(item!);
    expect(edit.moveRow).toHaveBeenCalledWith("a", { afterRowId: "c" }, { s: "o2" });
  });
});

describe("Kanban: Spalten verwalten", () => {
  const board = (editable: boolean) => {
    const changeOptions = vi.fn();
    const actions: any = { moveRow: vi.fn(), addRow: vi.fn(), updateView: vi.fn(), addProperty: vi.fn(), updateProperty: vi.fn(), changeOptions };
    const data = [row("a", { n: "Karte A", s: "o1" }, "a1")];
    const utils = wrap(
      <KanbanBoard base={base} view={base.views[0]} properties={[name, status]} rows={data} editable={editable} actions={actions} onOpenRow={() => {}} />,
    );
    return { changeOptions, actions, ...utils };
  };

  it("eine neue Spalte geht als einzelne Aenderung \"add\" an die Gruppierungs-Eigenschaft", () => {
    const { changeOptions } = board(true);
    fireEvent.click(screen.getByRole("button", { name: "Add column" }));
    const input = screen.getByLabelText("Column name");
    fireEvent.change(input, { target: { value: "  Pausiert " } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(changeOptions).toHaveBeenCalledTimes(1);
    expect(changeOptions).toHaveBeenCalledWith("s", { op: "add", name: "Pausiert" });
  });

  it("eine leere Eingabe oder Escape legt keine Spalte an", () => {
    const { changeOptions } = board(true);
    fireEvent.click(screen.getByRole("button", { name: "Add column" }));
    fireEvent.keyDown(screen.getByLabelText("Column name"), { key: "Enter" });
    expect(changeOptions).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Add column" }));
    fireEvent.change(screen.getByLabelText("Column name"), { target: { value: "x" } });
    fireEvent.keyDown(screen.getByLabelText("Column name"), { key: "Escape" });
    expect(changeOptions).not.toHaveBeenCalled();
  });

  it("Spalte verschieben aus dem Spaltenmenue (aussen nicht weiter)", async () => {
    const { changeOptions } = board(true);
    fireEvent.click(screen.getByRole("button", { name: "Column actions for Offen" }));
    await waitFor(() => expect(screen.getByText("Rename column")).toBeTruthy());
    expect(screen.getByRole("menuitem", { name: "Move column left", hidden: true }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("menuitem", { name: "Move column right", hidden: true }));
    expect(changeOptions).toHaveBeenCalledWith("s", { op: "move", optionId: "o1", direction: 1 });
  });

  it("Spalte umbenennen aus dem Spaltenmenue", async () => {
    const { changeOptions } = board(true);
    fireEvent.click(screen.getByRole("button", { name: "Column actions for Fertig" }));
    await waitFor(() => expect(screen.getByText("Rename column")).toBeTruthy());
    expect(screen.getByRole("menuitem", { name: "Move column right", hidden: true }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename column", hidden: true }));
    const input = await screen.findByLabelText("Column name");
    fireEvent.change(input, { target: { value: "Erledigt" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(changeOptions).toHaveBeenCalledWith("s", { op: "rename", optionId: "o2", name: "Erledigt" });
  });

  it("im Lesemodus gibt es keine Spaltenverwaltung", () => {
    board(false);
    expect(screen.queryByRole("button", { name: "Add column" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Column actions/ })).toBeNull();
  });
});
