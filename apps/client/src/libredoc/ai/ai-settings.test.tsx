// LibreDoc (AGPL-3.0).
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import AiSettings from "./pages/ai-settings";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
vi.mock("@/components/settings/settings-title.tsx", () => ({ default: ({ title }: any) => <h1>{title}</h1> }));
vi.mock("@/components/ui/document-title.tsx", () => ({ DocumentTitle: () => null }));
vi.mock("@/hooks/use-user-role.tsx", () => ({ default: () => ({ can: () => true, isAdmin: true }) }));
vi.mock("@/features/user/atoms/current-user-atom.ts", async () => {
  const { atom } = await import("jotai");
  return { workspaceAtom: atom(null) };
});
const post = vi.fn();
vi.mock("@/lib/api-client", () => ({ default: { post: (...a: any[]) => post(...a) } }));

beforeAll(() => {
  window.matchMedia ??= (media) =>
    ({ media, matches: false, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false }) as MediaQueryList;
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Object.defineProperty(document, "fonts", { value: { addEventListener() {}, removeEventListener() {} }, configurable: true });
});

const settings = (o: any = {}) => ({
  enabled: false, chat: false, notice: "", available: true, reason: null, level: "local", driver: "ollama", model: "m", host: "ollama:11434",
  hasKey: true, maxInputChars: 100, maxOutputTokens: 100, ratePerMinute: 20, managedByServer: false,
  connection: { serviceType: "ollama", url: "http://ollama:11434", model: "m", chatModel: "", allowExternal: false, hasApiKey: true },
  ...o,
});

const wrap = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MantineProvider>
        <MemoryRouter>
          <AiSettings />
        </MemoryRouter>
      </MantineProvider>
    </QueryClientProvider>,
  );

describe("AI settings form", () => {
  beforeEach(() => post.mockReset());

  it("asks for the key again when the address changes, then saves", async () => {
    post.mockResolvedValue({ data: settings() });
    wrap();
    fireEvent.change(await screen.findByLabelText("Address"), { target: { value: "http://other:11434" } });
    expect(screen.getByText("The server address was changed. Enter the access key again.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Access key"), { target: { value: "k" } });
    fireEvent.click(screen.getAllByText("Save")[0]);
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith("/ai/settings/connection", expect.objectContaining({ url: "http://other:11434", apiKey: "k", allowExternal: false })));
  });

  it("tests the saved connection", async () => {
    post.mockImplementation(async (url: string) =>
      url === "/ai/settings/test" ? { data: { ok: false, reason: "external-not-allowed" } } : { data: settings() });
    wrap();
    fireEvent.click(await screen.findByText("Test connection"));
    expect(await screen.findByText(/Turn on “Text may leave this network”/)).toBeTruthy();
  });

  it("is read-only when set by the server", async () => {
    post.mockResolvedValue({ data: settings({ managedByServer: true }) });
    wrap();
    expect(await screen.findByText("Set by the server configuration (.env)")).toBeTruthy();
    expect((screen.getByLabelText("Address") as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByText("Remove AI service")).toBeNull();
  });
});
