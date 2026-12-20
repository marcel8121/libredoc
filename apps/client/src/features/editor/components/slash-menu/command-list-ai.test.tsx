import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, cleanup } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { showAiMenuAtom } from "@/features/editor/atoms/editor-atoms";
import CommandList from "./command-list";
import { getSuggestionItems } from "./menu-items";

const ai = vi.hoisted(() => ({ allowed: false }));
vi.mock("@/libredoc/ai/hooks/use-ai-allowed", () => ({
  useAiAssistantAllowed: () => ai.allowed,
}));
vi.mock("@/main.tsx", async () => {
  const { QueryClient } = await import("@tanstack/react-query");
  return { queryClient: new QueryClient() };
});
vi.mock("@/i18n.ts", async () => {
  const { createInstance } = await import("i18next");
  const i18n = createInstance();
  await i18n.init({ lng: "en", resources: {} });
  return { default: i18n };
});
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

beforeAll(() => {
  window.matchMedia ??= (media) =>
    ({
      media,
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }) as unknown as MediaQueryList;
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= () => {};
});

afterEach(() => {
  cleanup();
  getDefaultStore().set(showAiMenuAtom, false);
});

const range = { from: 1, to: 3 };

const renderList = (allowed: boolean, query: string) => {
  ai.allowed = allowed;
  const chain: any = {};
  for (const name of ["focus", "deleteRange"]) chain[name] = vi.fn(() => chain);
  chain.run = vi.fn();
  const editor: any = { isDestroyed: false, chain: () => chain };
  const command = vi.fn((item) => item.command({ editor, range }));
  render(
    <MantineProvider>
      <CommandList
        items={getSuggestionItems({ query })}
        command={command}
        editor={editor}
        range={range}
      />
    </MantineProvider>,
  );
  return chain;
};

describe("slash menu AI assistant item", () => {
  it("is found with /ki and /ai when the assistant is allowed", () => {
    for (const query of ["ki", "ai"]) {
      renderList(true, query);
      expect(screen.getByRole("option", { name: /AI assistant/ })).toBeTruthy();
      cleanup();
    }
  });

  it("is hidden when the assistant is not allowed", () => {
    renderList(false, "ai");
    expect(screen.queryByRole("option", { name: /AI assistant/ })).toBeNull();
  });

  it("removes the typed slash text and opens the assistant", () => {
    const chain = renderList(true, "ai");
    expect(getDefaultStore().get(showAiMenuAtom)).toBe(false);
    fireEvent.click(screen.getByRole("option", { name: /AI assistant/ }));
    expect(chain.deleteRange).toHaveBeenCalledWith(range);
    expect(chain.run).toHaveBeenCalled();
    expect(getDefaultStore().get(showAiMenuAtom)).toBe(true);
  });
});
