import { MantineProvider } from "@mantine/core";
import { ModalsProvider } from "@mantine/modals";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) => k.replace(/\{\{(\w+)\}\}/g, (_m, key) => String(o?.[key] ?? "")),
    i18n: { language: "de" },
  }),
}));

const q = vi.hoisted(() => ({
  lists: [] as any[],
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
}));
vi.mock("./queries/card-query", () => ({
  useCardChecklists: () => ({ data: q.lists }),
  useChecklistActions: () => ({
    create: { mutate: q.create, isPending: false },
    update: { mutate: q.update, isPending: false },
    remove: { mutate: q.remove, isPending: false },
  }),
}));

import { ChecklistsSection } from "./components/card/checklists-section";

beforeAll(() => {
  window.matchMedia ??= (media) => ({ media, matches: false, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList;
});
beforeEach(() => {
  q.create.mockReset();
  q.update.mockReset();
  q.remove.mockReset();
  q.lists = [
    {
      id: "l1",
      rowId: "r",
      title: "Reise",
      items: [
        { id: "a", text: "Koffer packen", done: true },
        { id: "b", text: "Ticket <b>buchen</b>", done: false },
      ],
    },
  ];
});

const show = (editable: boolean) =>
  render(
    <MantineProvider>
      <ModalsProvider>
        <ChecklistsSection pageId="p" rowId="r" editable={editable} />
      </ModalsProvider>
    </MantineProvider>,
  );

describe("ChecklistsSection", () => {
  it("zeigt Titel, Fortschritt und Punkte; Text bleibt Text", () => {
    show(true);
    expect(screen.getByText("1/2")).toBeTruthy();
    expect(screen.getByLabelText("Koffer packen")).toBeTruthy();
    expect(screen.getByText("Ticket <b>buchen</b>")).toBeTruthy();
    expect(document.querySelector("b")).toBeNull();
  });

  it("abhaken sendet genau diese Änderung", () => {
    show(true);
    fireEvent.click(screen.getByLabelText("Ticket <b>buchen</b>"));
    expect(q.update).toHaveBeenCalledWith({ checklistId: "l1", updateItem: { id: "b", done: true } });
  });

  it("Punkt hinzufügen: Enter sendet getrimmt, leer nicht", () => {
    show(true);
    const box = screen.getByLabelText("Add an item");
    fireEvent.keyDown(box, { key: "Enter" });
    expect(q.update).not.toHaveBeenCalled();
    fireEvent.change(box, { target: { value: "  Pass prüfen " } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(q.update.mock.calls[0][0]).toEqual({ checklistId: "l1", addItem: { text: "Pass prüfen" } });
  });

  it("Punkt umbenennen und entfernen", () => {
    show(true);
    fireEvent.click(screen.getByText("Koffer packen"));
    const box = screen.getByLabelText("Edit item");
    fireEvent.change(box, { target: { value: "Koffer und Tasche" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(q.update).toHaveBeenLastCalledWith({ checklistId: "l1", updateItem: { id: "a", text: "Koffer und Tasche" } });
    fireEvent.click(screen.getByRole("button", { name: "Delete item Koffer packen" }));
    expect(q.update).toHaveBeenLastCalledWith({ checklistId: "l1", deleteItemId: "a" });
  });

  it("Titel ändern speichert beim Verlassen; leerer Titel wird zurückgesetzt", () => {
    show(true);
    const title = screen.getByLabelText("Checklist title") as HTMLInputElement;
    fireEvent.change(title, { target: { value: "Reise 2027" } });
    fireEvent.blur(title);
    expect(q.update).toHaveBeenLastCalledWith({ checklistId: "l1", title: "Reise 2027" });
    q.update.mockReset();
    fireEvent.change(title, { target: { value: "  " } });
    fireEvent.blur(title);
    expect(q.update).not.toHaveBeenCalled();
    expect(title.value).toBe("Reise");
  });

  it("Checkliste anlegen und löschen (mit Rückfrage)", async () => {
    show(true);
    fireEvent.click(screen.getByRole("button", { name: "Add checklist" }));
    expect(q.create).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getAllByRole("button", { name: "Delete checklist" })[0]);
    expect(q.remove).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    await waitFor(() => expect(q.remove.mock.calls[0][0]).toBe("l1"));
  });

  it("im Lesemodus: nur ansehen, keine Knöpfe, ohne Listen gar nichts", () => {
    const view = show(false);
    expect((screen.getByLabelText("Koffer packen") as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Add checklist" })).toBeNull();
    expect(screen.queryByLabelText("Add an item")).toBeNull();
    view.unmount();
    q.lists = [];
    const empty = show(false);
    expect(empty.container.querySelector("section")).toBeNull();
  });
});

describe("ChecklistsSection: Titel von anderen", () => {
  it("ein neuer Titel vom Server wird übernommen und beim Verlassen des Feldes nicht zurückgeschrieben", () => {
    const view = render(
      <MantineProvider>
        <ModalsProvider>
          <ChecklistsSection pageId="p" rowId="r" editable />
        </ModalsProvider>
      </MantineProvider>,
    );
    const title = screen.getByLabelText("Checklist title") as HTMLInputElement;
    expect(title.value).toBe("Reise");
    q.lists = [{ ...q.lists[0], title: "Reise 2027 (von Anna)" }];
    view.rerender(
      <MantineProvider>
        <ModalsProvider>
          <ChecklistsSection pageId="p" rowId="r" editable />
        </ModalsProvider>
      </MantineProvider>,
    );
    expect((screen.getByLabelText("Checklist title") as HTMLInputElement).value).toBe("Reise 2027 (von Anna)");
    fireEvent.blur(screen.getByLabelText("Checklist title"));
    expect(q.update).not.toHaveBeenCalled();
  });
});

