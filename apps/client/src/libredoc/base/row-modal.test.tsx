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
  // Textarea mit automatischer Hoehe (Mantine) hoert auf das Laden von Schriften; jsdom kennt document.fonts nicht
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

describe("Karte oeffnen (RowModal): Beschreibung", () => {
  it("zeigt Langtext-Eigenschaften als grosses Feld unter dem Titel und speichert beim Verlassen", () => {
    const actions = show([title, desc], { n: "Karte", d: "alt" });
    const box = screen.getByLabelText("Beschreibung") as HTMLTextAreaElement;
    expect(box.value).toBe("alt");
    expect(screen.queryByRole("button", { name: "Add description" })).toBeNull();
    fireEvent.change(box, { target: { value: "neu\nzweite Zeile" } });
    fireEvent.blur(box);
    expect(actions.updateCells).toHaveBeenCalledWith("r1", { d: "neu\nzweite Zeile" });
  });

  it("speichert nichts, wenn sich der Text nicht geaendert hat, und leert mit null", () => {
    const actions = show([title, desc], { n: "Karte", d: "alt" });
    const box = screen.getByLabelText("Beschreibung");
    fireEvent.blur(box);
    expect(actions.updateCells).not.toHaveBeenCalled();
    fireEvent.change(box, { target: { value: "   " } });
    fireEvent.blur(box);
    expect(actions.updateCells).toHaveBeenCalledWith("r1", { d: null });
  });

  it("ohne Langtext-Eigenschaft gibt es einen Knopf, der eine Beschreibung anlegt", () => {
    const actions = show([title], { n: "Karte" });
    fireEvent.click(screen.getByRole("button", { name: "Add description" }));
    expect(actions.addProperty).toHaveBeenCalledWith("Description", "longText");
  });

  it("im Lesemodus: nur lesbar, kein Knopf", () => {
    show([title, desc], { n: "Karte", d: "Text" }, false);
    expect((screen.getByLabelText("Beschreibung") as HTMLTextAreaElement).readOnly).toBe(true);
    cleanupButton();
  });
});

function cleanupButton() {
  expect(screen.queryByRole("button", { name: "Add description" })).toBeNull();
}

describe("Karte oeffnen (RowModal): Zeile loeschen", () => {
  it("fragt nach und loescht erst nach der Bestaetigung", async () => {
    const actions = show([title], { n: "Karte" });
    fireEvent.click(screen.getByRole("button", { name: "Delete row" }));
    expect(await screen.findByText(/comments, checklists and attachments/)).toBeTruthy();
    expect(actions.deleteRows).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(actions.deleteRows).toHaveBeenCalledWith(["r1"]));
    expect(actions.onClose).toHaveBeenCalled();
  });

  it("Abbrechen laesst alles wie es ist", async () => {
    const actions = show([title], { n: "Karte" });
    fireEvent.click(screen.getByRole("button", { name: "Delete row" }));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(actions.deleteRows).not.toHaveBeenCalled();
    expect(actions.onClose).not.toHaveBeenCalled();
  });
});

describe("Karte oeffnen (RowModal): Beschreibung anlegen", () => {
  it("Doppelklick legt die Beschreibung nur einmal an", async () => {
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

