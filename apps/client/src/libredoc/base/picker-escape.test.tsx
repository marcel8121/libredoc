import { MantineProvider, Modal } from "@mantine/core";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, expect, it, vi } from "vitest";
import type { IBaseProperty } from "./types/base.types";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
vi.mock("./queries/base-query", () => ({}));

import { SelectPicker } from "./components/cells/select-picker";

beforeAll(() => {
  window.matchMedia ??= (media) => ({ media, matches: false, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList;
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

it("Escape in the label search does not close the card", () => {
  const prop: IBaseProperty = { id: "l", name: "Labels", type: "multiSelect", position: "a", isPrimary: false, typeOptions: { options: [] } };
  const onClose = vi.fn();
  render(
    <MantineProvider>
      <Modal opened onClose={onClose} title="Card" transitionProps={{ duration: 0 }}>
        <SelectPicker prop={prop} value={[]} multiple actions={{} as any} onChange={vi.fn()} />
      </Modal>
    </MantineProvider>,
  );
  fireEvent.keyDown(screen.getByPlaceholderText("Search or create an option"), { key: "Escape" });
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.keyDown(screen.getByText("Card"), { key: "Escape" });
  expect(onClose).toHaveBeenCalledTimes(1);
});
