import { MantineProvider } from "@mantine/core";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string) => k }),
  initReactI18next: { type: "3rdParty", init() {} },
}));
vi.mock("./queries/base-query", () => ({}));
vi.mock("./components/csv-export-button", () => ({ CsvExportButton: () => null }));
import { FilterText } from "./components/view-toolbar";

beforeAll(() => {
  window.matchMedia ??= (media) => ({ media, matches: false, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList;
});
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it("saves once after a pause, and at once on leaving the field", () => {
  const onCommit = vi.fn();
  const ui = (value: string) => (
    <MantineProvider>
      <FilterText value={value} onCommit={onCommit} />
    </MantineProvider>
  );
  const view = render(ui(""));
  const box = screen.getByRole("textbox") as HTMLInputElement;
  fireEvent.change(box, { target: { value: "a" } });
  fireEvent.change(box, { target: { value: "ab" } });
  expect(onCommit).not.toHaveBeenCalled();
  act(() => void vi.advanceTimersByTime(400));
  expect(onCommit.mock.calls).toEqual([["ab"]]);

  fireEvent.change(box, { target: { value: "abc" } });
  fireEvent.blur(box);
  expect(onCommit).toHaveBeenLastCalledWith("abc");
  view.rerender(ui("other filter"));
  expect(box.value).toBe("other filter");
});
