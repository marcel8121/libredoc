import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { labelPropertyOf, labelsOf } from "./base.utils";
import type { IBaseProperty, IBaseRow } from "./types/base.types";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: "de" } }),
}));
vi.mock("./queries/base-query", () => ({}));
vi.mock("./components/cells/select-picker", () => ({
  SelectPicker: ({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) => (
    <button onClick={() => onChange([...value, "neu"])}>picker</button>
  ),
}));
vi.mock("./components/property-menu", () => ({ OptionsModal: ({ opened }: { opened: boolean }) => (opened ? <div>options-modal</div> : null) }));

import { LabelsSection } from "./components/card/labels-section";

beforeAll(() => {
  window.matchMedia ??= (media) => ({ media, matches: false, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList;
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

const text: IBaseProperty = { id: "t", name: "Name", type: "text", position: "a", typeOptions: null, isPrimary: true };
const tags: IBaseProperty = {
  id: "l",
  name: "Etiketten",
  type: "multiSelect",
  position: "b",
  isPrimary: false,
  typeOptions: { options: [{ id: "o1", name: "Dringend", color: "red" }, { id: "o2", name: "Idee", color: "blue" }, { id: "o3", name: "Später", color: "gray" }] },
};
const other: IBaseProperty = { ...tags, id: "m", name: "Zweite Auswahl" };
const row = (cells: IBaseRow["cells"]): IBaseRow => ({ id: "r", cells, position: "a", createdAt: "", updatedAt: "", creatorId: null, lastUpdatedById: null });

describe("Etiketten: Hilfen", () => {
  it("die erste Mehrfachauswahl dient als Etiketten", () => {
    expect(labelPropertyOf([text, tags, other])?.id).toBe("l");
    expect(labelPropertyOf([text])).toBeUndefined();
  });
  it("gewählte Etiketten in Reihenfolge der Optionen; Unbekanntes und Falsches wird ignoriert", () => {
    expect(labelsOf(tags, row({ l: ["o2", "o1", "weg"] })).map((o) => o.name)).toEqual(["Dringend", "Idee"]);
    expect(labelsOf(tags, row({ l: "o1" as any }))).toEqual([]);
    expect(labelsOf(tags, row({}))).toEqual([]);
    expect(labelsOf(undefined, row({ l: ["o1"] }))).toEqual([]);
  });
});

describe("LabelsSection", () => {
  const show = (props: Partial<Parameters<typeof LabelsSection>[0]>) => {
    const actions: any = { addProperty: vi.fn() };
    const onChange = vi.fn();
    render(
      <MantineProvider>
        <LabelsSection prop={tags} selected={[]} editable actions={actions} onChange={onChange} {...props} />
      </MantineProvider>,
    );
    return { actions, onChange };
  };

  it("zeigt gewählte Etiketten mit Namen (nicht nur Farbe)", () => {
    show({ selected: [tags.typeOptions!.options![0] as any] });
    expect(screen.getByText("Dringend")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Choose card labels" }).textContent).toContain("Edit");
  });

  it("ohne Etiketten-Eigenschaft legt der Knopf eine Mehrfachauswahl an", () => {
    const { actions } = show({ prop: undefined });
    fireEvent.click(screen.getByRole("button", { name: "Add card labels" }));
    expect(actions.addProperty).toHaveBeenCalledWith("Card labels", "multiSelect", { options: [] });
  });

  it("im Lesemodus: nichts ohne Etiketten, sonst nur die Namen", () => {
    const view = render(
      <MantineProvider>
        <LabelsSection prop={tags} selected={[]} editable={false} actions={{} as any} onChange={() => {}} />
      </MantineProvider>,
    );
    expect(view.container.querySelector("section")).toBeNull();
    view.unmount();
    show({ editable: false, selected: [tags.typeOptions!.options![1] as any] });
    expect(screen.getByText("Idee")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Choose card labels" })).toBeNull();
  });

  it("Auswahl und Verwaltung", async () => {
    const { onChange } = show({});
    fireEvent.click(screen.getByRole("button", { name: "Choose card labels" }));
    fireEvent.click(await screen.findByText("picker"));
    expect(onChange).toHaveBeenCalledWith(["neu"]);
    fireEvent.click(screen.getByText("Manage card labels"));
    expect(await screen.findByText("options-modal")).toBeTruthy();
  });

  it("Doppelklick auf Etiketten hinzufuegen legt die Eigenschaft nur einmal an", async () => {
    let finish!: () => void;
    const actions: any = { addProperty: vi.fn(() => new Promise<void>((r) => (finish = r))) };
    render(
      <MantineProvider>
        <LabelsSection prop={undefined} selected={[]} editable actions={actions} onChange={() => {}} />
      </MantineProvider>,
    );
    const button = screen.getByRole("button", { name: "Add card labels" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(actions.addProperty).toHaveBeenCalledTimes(1);
    finish();
    await waitFor(() => expect((screen.getByRole("button", { name: "Add card labels" }) as HTMLButtonElement).disabled).toBe(false));
  });
});
