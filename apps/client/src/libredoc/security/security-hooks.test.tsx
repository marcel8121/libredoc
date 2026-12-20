import { renderHook } from "@testing-library/react";
import { Provider, createStore } from "jotai";
import { describe, expect, it, vi } from "vitest";
import { workspaceAtom } from "@/features/user/atoms/current-user-atom.ts";
import { useExportDisabled } from "./hooks/use-export-disabled";
import { useDisablePrint, usePrintBlockReason } from "./hooks/use-disable-print";

let space: any = undefined;
// Plain-Atom statt des gespeicherten Atoms (localStorage ist in den Tests aus)
vi.mock("@/features/user/atoms/current-user-atom.ts", async () => ({
  workspaceAtom: (await import("jotai")).atom<any>(null),
}));
vi.mock("@/features/space/queries/space-query.ts", () => ({
  useSpaceQuery: () => ({ data: space }),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const wrapper = (workspace: any) => {
  const store = createStore();
  store.set(workspaceAtom, workspace);
  return ({ children }: { children: React.ReactNode }) => <Provider store={store}>{children}</Provider>;
};

describe("useExportDisabled", () => {
  it("erlaubt Export ohne Sperre", () => {
    space = { settings: {} };
    const { result } = renderHook(() => useExportDisabled("s"), { wrapper: wrapper({ settings: {} }) });
    expect(result.current).toEqual({ exportDisabled: false, exportDisabledLabel: null });
  });

  it("sperrt global und nennt die Verwaltung als Grund", () => {
    space = { settings: {} };
    const { result } = renderHook(() => useExportDisabled("s"), {
      wrapper: wrapper({ settings: { export: { disabled: true } } }),
    });
    expect(result.current.exportDisabled).toBe(true);
    expect(result.current.exportDisabledLabel).toBe("Export has been disabled by an administrator");
  });

  it("sperrt pro Bereich, aber nur wenn ein Bereich angefragt wird", () => {
    space = { settings: { export: { disabled: true } } };
    const w = wrapper({ settings: {} });
    expect(renderHook(() => useExportDisabled("s"), { wrapper: w }).result.current.exportDisabledLabel).toBe(
      "Export is disabled in this space",
    );
    expect(renderHook(() => useExportDisabled(undefined), { wrapper: w }).result.current.exportDisabled).toBe(false);
  });
});

describe("useDisablePrint", () => {
  it("setzt und entfernt Druck-Sperre samt Stil", () => {
    const w = wrapper({});
    const { result, rerender } = renderHook(
      ({ reason }: { reason: string | null }) => {
        useDisablePrint(reason);
        return usePrintBlockReason();
      },
      { wrapper: w, initialProps: { reason: null as string | null } },
    );
    expect(result.current).toBeNull();
    const styles = () => Array.from(document.head.querySelectorAll("style")).filter((s) => s.textContent?.includes("@media print"));
    expect(styles()).toHaveLength(0);
    rerender({ reason: "gesperrt" });
    expect(result.current).toBe("gesperrt");
    expect(styles()).toHaveLength(1);
    rerender({ reason: null });
    expect(result.current).toBeNull();
    expect(styles()).toHaveLength(0);
  });
});
