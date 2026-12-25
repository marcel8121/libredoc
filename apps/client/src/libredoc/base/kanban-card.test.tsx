import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { KanbanBoard } from "./components/kanban/kanban-board";
import { ViewToolbar } from "./components/view-toolbar";
import type { IBase, IBaseProperty, IBaseRow, IBaseView } from "./types/base.types";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: "en" } }),
}));
vi.mock("./queries/card-query", () => ({ useCardSummary: () => ({ data: undefined }) }));
vi.mock("./components/csv-export-button", () => ({ CsvExportButton: () => null }));

const name: IBaseProperty = { id: "n", name: "Name", type: "text", position: "a", typeOptions: null, isPrimary: true };
const status: IBaseProperty = {
  id: "s", name: "Status", type: "select", position: "b", isPrimary: false,
  typeOptions: { options: [{ id: "o1", name: "Open", color: "blue" }] },
};
const text: IBaseProperty = { id: "l", name: "Details", type: "longText", position: "c", typeOptions: null, isPrimary: false };
const properties = [name, status, text];

const board: IBaseView = { id: "v1", name: "Board", type: "kanban", position: "a", config: { groupByPropertyId: "s" } };
const table: IBaseView = { id: "v2", name: "Table", type: "table", position: "b", config: {} };
const base: IBase = { id: "p1", slugId: "s", title: "B", icon: null, spaceId: "sp", properties, views: [board, table], permissions: { canEdit: false } };
const row = (id: string, cells: IBaseRow["cells"]): IBaseRow => ({ id, cells, position: id, createdAt: "", updatedAt: "", creatorId: null, lastUpdatedById: null });

beforeAll(() => {
  window.matchMedia ??= (media) => ({ media, matches: false, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false }) as MediaQueryList;
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as any;
});

const wrap = (ui: React.ReactNode) => render(<MantineProvider>{ui}</MantineProvider>);

describe("Kanban cards and long text", () => {
  it("shows an icon instead of the description", () => {
    wrap(
      <KanbanBoard
        base={base}
        view={board}
        properties={properties}
        rows={[row("a", { n: "Card A", s: "o1", l: "secret description" }), row("b", { n: "Card B", s: "o1", l: "  " })]}
        editable={false}
        actions={{} as any}
        onOpenRow={() => {}}
      />,
    );
    expect(screen.queryByText("secret description")).toBeNull();
    const icons = screen.getAllByRole("img", { name: "This card has a description" });
    expect(icons).toHaveLength(1);
    expect(icons[0].closest("[data-libredoc-card]")?.getAttribute("data-libredoc-card")).toBe("a");
  });

  it.each([
    [board, false],
    [table, true],
  ])("offers long text as a visible property only outside the board", async (view, offered) => {
    wrap(
      <ViewToolbar base={base} view={view} editable={false} actions={{} as any} onSelectView={() => {}} search="" onSearch={() => {}} onNew={() => {}} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Properties" }));
    await waitFor(() => expect(screen.getByLabelText("Status")).toBeTruthy());
    expect(screen.queryByLabelText("Details") !== null).toBe(offered);
  });
});
