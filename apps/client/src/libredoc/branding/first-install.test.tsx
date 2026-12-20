import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

// Frische Installation: es gibt noch keinen Arbeitsbereich, /workspace/public und /announcements/public antworten mit 404.
// Fehler dieser Art: Die Einrichtungsseite loeste eine Endlosschleife von Anfragen aus und blieb leer.
const notFound = () => Promise.reject({ response: { status: 404, data: { message: "Workspace not found" } } });
const getPublic = vi.fn(notFound);
const getAnnouncements = vi.fn(notFound);

vi.mock("@/features/workspace/services/workspace-service.ts", () => ({ getWorkspacePublicData: () => getPublic() }));
vi.mock("@/libredoc/announcement/services/announcement-service", async (orig) => ({
  ...(await orig<any>()),
  getPublicAnnouncements: () => getAnnouncements(),
  getCurrentAnnouncements: () => Promise.resolve([]),
}));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: "en-US" } }) }));
vi.mock("@/features/auth/components/setup-workspace-form.tsx", async () => {
  const { AuthLayout } = await import("@/features/auth/components/auth-layout.tsx");
  return { SetupWorkspaceForm: () => <AuthLayout><div>setup-form</div></AuthLayout> };
});
vi.mock("@/components/ui/document-title.tsx", () => ({ DocumentTitle: () => null }));
vi.mock("@/ee/hooks/use-feature", () => ({ useHasFeature: () => false }));

beforeAll(() => {
  window.matchMedia ??= (media) =>
    ({ media, matches: false, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false }) as MediaQueryList;
});

describe("Erstinstallation ohne Arbeitsbereich", () => {
  beforeEach(() => { getPublic.mockClear(); getAnnouncements.mockClear(); });

  it("zeigt das Einrichtungsformular sofort und fragt hoechstens einmal je Endpunkt ab", async () => {
    const SetupWorkspace = (await import("@/pages/auth/setup-workspace.tsx")).default;
    const qc = new QueryClient(); // Standardwerte wie in der Anwendung (inkl. Wiederholungen)
    render(
      <QueryClientProvider client={qc}>
        <MantineProvider>
          <MemoryRouter>
            <SetupWorkspace />
          </MemoryRouter>
        </MantineProvider>
      </QueryClientProvider>,
    );
    expect(await screen.findByText("setup-form", {}, { timeout: 2000 })).toBeTruthy();
    // Zeit lassen: eine Schleife wuerde jetzt hunderte Anfragen erzeugen
    await new Promise((r) => setTimeout(r, 1200));
    expect(screen.queryByText("setup-form")).toBeTruthy();
    expect(getPublic.mock.calls.length).toBeLessThanOrEqual(2);
    expect(getAnnouncements.mock.calls.length).toBeLessThanOrEqual(2);
  });
});
