import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import ShareGate from "./share-gate";
import {
  endOfDayIso,
  shareGateReason,
  toDayInput,
} from "./share-guard-service";

const unlockShare = vi.fn();
vi.mock("./share-guard-service", async (orig) => ({
  ...(await orig<typeof import("./share-guard-service")>()),
  unlockShare: (...args: unknown[]) => unlockShare(...args),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

beforeAll(() => {
  window.matchMedia ??= (media) =>
    ({
      media,
      matches: false,
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent: () => false,
    }) as MediaQueryList;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as any;
});

const wrap = (ui: React.ReactNode, client = new QueryClient()) =>
  render(
    <QueryClientProvider client={client}>
      <MantineProvider>{ui}</MantineProvider>
    </QueryClientProvider>,
  );

describe("shareGateReason", () => {
  it("erkennt abgelaufene und passwortgeschuetzte Links", () => {
    expect(shareGateReason({ response: { data: { code: "SHARE_EXPIRED" } } })).toEqual({ kind: "expired" });
    expect(
      shareGateReason({ response: { data: { code: "SHARE_PASSWORD_REQUIRED", shareId: "abc" } } }),
    ).toEqual({ kind: "password", shareId: "abc" });
  });

  it("ignoriert andere Fehler", () => {
    expect(shareGateReason(undefined)).toBeNull();
    expect(shareGateReason({ response: { data: { message: "x" } } })).toBeNull();
    expect(shareGateReason({ response: { data: { code: "SHARE_PASSWORD_REQUIRED" } } })).toBeNull();
  });
});

describe("Datumshilfen", () => {
  it("rechnet Tag <-> ISO ohne Verschiebung um", () => {
    expect(toDayInput(endOfDayIso("2027-03-05"))).toBe("2027-03-05");
    expect(toDayInput(null)).toBe("");
    const end = new Date(endOfDayIso("2027-03-05"));
    expect([end.getHours(), end.getMinutes()]).toEqual([23, 59]);
  });
});

describe("ShareGate", () => {
  beforeEach(() => unlockShare.mockReset());

  it("zeigt bei abgelaufenem Link nur den Hinweis", () => {
    wrap(<ShareGate reason={{ kind: "expired" }} />);
    expect(screen.getByText("This link has expired")).toBeTruthy();
    expect(screen.queryByPlaceholderText("Password")).toBeNull();
  });

  it("schaltet mit richtigem Passwort frei und laedt neu", async () => {
    unlockShare.mockResolvedValue({ ok: true });
    const client = new QueryClient();
    const reset = vi.spyOn(client, "resetQueries");
    wrap(<ShareGate reason={{ kind: "password", shareId: "s1" }} />, client);
    fireEvent.change(screen.getByPlaceholderText("Password"), { target: { value: "geheim" } });
    fireEvent.click(screen.getByRole("button", { name: "Open page" }));
    await waitFor(() => expect(unlockShare).toHaveBeenCalledWith("s1", "geheim"));
    await waitFor(() => expect(reset).toHaveBeenCalled());
  });

  it("zeigt bei falschem Passwort eine Meldung und laedt nicht neu", async () => {
    unlockShare.mockResolvedValue({ ok: false, status: 403 });
    const client = new QueryClient();
    const reset = vi.spyOn(client, "resetQueries");
    wrap(<ShareGate reason={{ kind: "password", shareId: "s1" }} />, client);
    fireEvent.change(screen.getByPlaceholderText("Password"), { target: { value: "falsch" } });
    fireEvent.click(screen.getByRole("button", { name: "Open page" }));
    await waitFor(() => expect(screen.getByText("The password is wrong.")).toBeTruthy());
    expect(reset).not.toHaveBeenCalled();
  });

  it("meldet zu viele Fehlversuche", async () => {
    unlockShare.mockResolvedValue({ ok: false, status: 429 });
    wrap(<ShareGate reason={{ kind: "password", shareId: "s1" }} />);
    fireEvent.change(screen.getByPlaceholderText("Password"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Open page" }));
    await waitFor(() =>
      expect(screen.getByText("Too many wrong passwords. Please try again later.")).toBeTruthy(),
    );
  });
});
