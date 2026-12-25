import { MantineProvider } from "@mantine/core";
import { ModalsProvider } from "@mantine/modals";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { IBaseProperty, IBaseRow } from "./types/base.types";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: "de" } }),
}));
vi.mock("./queries/base-query", () => ({}));
vi.mock("./components/card/comments-section", () => ({ CommentsSection: () => null }));
vi.mock("./components/card/files-section", () => ({ FilesSection: () => null }));
vi.mock("./components/card/labels-section", () => ({ LabelsSection: () => null }));
vi.mock("./components/card/checklists-section", () => ({ ChecklistsSection: () => null }));

import { RowModal } from "./components/row-modal";

beforeAll(() => {
  (document as any).fonts ??= { addEventListener() {}, removeEventListener() {} };
  window.matchMedia ??= (media) => ({ media, matches: false, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList;
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

const title: IBaseProperty = { id: "n", name: "Name", type: "text", position: "a", typeOptions: null, isPrimary: true };
const desc: IBaseProperty = { id: "d", name: "Beschreibung", type: "longText", position: "b", typeOptions: null, isPrimary: false };
const row = (cells: IBaseRow["cells"]): IBaseRow => ({ id: "r1", cells, position: "a", createdAt: "", updatedAt: "", creatorId: null, lastUpdatedById: null });

const show = (properties: IBaseProperty[], cells: IBaseRow["cells"], editable = true) => {
  const actions: any = { updateCells: vi.fn(), addProperty: vi.fn(), deleteRows: vi.fn() };
  const onClose = vi.fn();
  render(
    <MantineProvider>
      <ModalsProvider>
        <RowModal row={row(cells)} pageId="p1" spaceId="s" properties={properties} editable={editable} actions={actions} onClose={onClose} />
      </ModalsProvider>
    </MantineProvider>,
  );
  return Object.assign(actions, { onClose });
};

describe("open card (RowModal): title", () => {
  it("puts the cursor into the title of a new card only", async () => {
    show([title], {});
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Name")));
  });

  it("leaves the title of a named card alone", async () => {
    show([title], { n: "Karte" });
    await waitFor(() => expect(document.activeElement?.tagName).toBe("BUTTON"));
  });
});

describe("open card (RowModal): description", () => {
  it("shows long-text properties as a large field below the title and saves on leaving", () => {
    const actions = show([title, desc], { n: "Karte", d: "alt" });
    const box = screen.getByLabelText("Beschreibung") as HTMLTextAreaElement;
    expect(box.value).toBe("alt");
    expect(screen.queryByRole("button", { name: "Add description" })).toBeNull();
    fireEvent.change(box, { target: { value: "neu\nzweite Zeile" } });
    fireEvent.blur(box);
    expect(actions.updateCells).toHaveBeenCalledWith("r1", { d: "neu\nzweite Zeile" });
  });

  it("saves nothing if the text has not changed, and clears with null", () => {
    const actions = show([title, desc], { n: "Karte", d: "alt" });
    const box = screen.getByLabelText("Beschreibung");
    fireEvent.blur(box);
    expect(actions.updateCells).not.toHaveBeenCalled();
    fireEvent.change(box, { target: { value: "   " } });
    fireEvent.blur(box);
    expect(actions.updateCells).toHaveBeenCalledWith("r1", { d: null });
  });

  it("without a long-text property there is a button that creates a description", () => {
    const actions = show([title], { n: "Karte" });
    fireEvent.click(screen.getByRole("button", { name: "Add description" }));
    expect(actions.addProperty).toHaveBeenCalledWith("Description", "longText");
  });

  it("read-only: readable only, no button", () => {
    show([title, desc], { n: "Karte", d: "Text" }, false);
    expect((screen.getByLabelText("Beschreibung") as HTMLTextAreaElement).readOnly).toBe(true);
    cleanupButton();
  });
});

function cleanupButton() {
  expect(screen.queryByRole("button", { name: "Add description" })).toBeNull();
}

describe("open card (RowModal): edits of two people", () => {
  const ui = (cells: IBaseRow["cells"], actions: any, open = true) => (
    <MantineProvider>
      <ModalsProvider>
        <RowModal row={open ? row(cells) : null} pageId="p1" spaceId="s" properties={[title, desc]} editable actions={actions} onClose={actions.onClose} />
      </ModalsProvider>
    </MantineProvider>
  );
  const setup = () => {
    const actions: any = { updateCells: vi.fn(), addProperty: vi.fn(), deleteRows: vi.fn(), onClose: vi.fn() };
    return { actions, view: render(ui({ n: "Old", d: "text" }, actions)) };
  };

  it("does not write an old title back when someone else renamed the card", () => {
    const { actions, view } = setup();
    view.rerender(ui({ n: "Renamed", d: "text" }, actions));
    expect(screen.getByDisplayValue("Renamed")).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(actions.updateCells).not.toHaveBeenCalled();
  });

  it("keeps the own draft during a refresh and saves it when the card closes", async () => {
    const { actions, view } = setup();
    fireEvent.change(screen.getByLabelText("Beschreibung"), { target: { value: "my draft" } });
    view.rerender(ui({ n: "Old", d: "from someone else" }, actions));
    expect(screen.getByDisplayValue("my draft")).toBeTruthy();
    view.unmount();
    expect(actions.updateCells).toHaveBeenCalledWith("r1", { d: "my draft" });
  });
});

describe("open card (RowModal): delete row", () => {
  it("asks and deletes only after confirmation", async () => {
    const actions = show([title], { n: "Karte" });
    fireEvent.click(screen.getByRole("button", { name: "Delete row" }));
    expect(await screen.findByText(/comments, checklists and attachments/)).toBeTruthy();
    expect(actions.deleteRows).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(actions.deleteRows).toHaveBeenCalledWith(["r1"]));
    expect(actions.onClose).toHaveBeenCalled();
  });

  it("cancel leaves everything as it is", async () => {
    const actions = show([title], { n: "Karte" });
    fireEvent.click(screen.getByRole("button", { name: "Delete row" }));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(actions.deleteRows).not.toHaveBeenCalled();
    expect(actions.onClose).not.toHaveBeenCalled();
  });
});

describe("open card (RowModal): create description", () => {
  it("double-click creates the description only once", async () => {
    let finish!: () => void;
    const actions = show([title], { n: "Karte" });
    actions.addProperty.mockImplementation(() => new Promise<void>((r) => (finish = r)));
    const button = screen.getByRole("button", { name: "Add description" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(actions.addProperty).toHaveBeenCalledTimes(1);
    finish();
    await waitFor(() => expect((screen.getByRole("button", { name: "Add description" }) as HTMLButtonElement).disabled).toBe(false));
  });
});

