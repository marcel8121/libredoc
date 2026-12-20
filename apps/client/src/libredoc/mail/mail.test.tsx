import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { MailUnavailableNotice } from "./mail-unavailable-notice";
import MailSettings, { WARNINGS } from "./pages/mail-settings";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
vi.mock("@/components/settings/settings-title.tsx", () => ({ default: ({ title }: any) => <h1>{title}</h1> }));
vi.mock("@/components/ui/document-title.tsx", () => ({ DocumentTitle: () => null }));
let canSettings = true;
vi.mock("@/hooks/use-user-role.tsx", () => ({ default: () => ({ can: () => canSettings, isAdmin: canSettings }) }));
const post = vi.fn();
vi.mock("@/lib/api-client", () => ({ default: { post: (...a: any[]) => post(...a) } }));

beforeAll(() => {
  window.matchMedia ??= (media) =>
    ({ media, matches: false, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false }) as MediaQueryList;
});

const wrap = (ui: React.ReactNode) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MantineProvider>
        <MemoryRouter>{ui}</MemoryRouter>
      </MantineProvider>
    </QueryClientProvider>,
  );
};

const status = (o: any = {}) => ({
  driver: "smtp", sends: true, ready: true, fromAddress: "libredoc@example.org", fromName: "LibreDoc", host: "mail.example.org", port: 587,
  tls: "starttls-required", hasCredentials: true, blockedDomains: [], warnings: [], ...o,
});

describe("Hinweis in den Benachrichtigungs-Einstellungen", () => {
  beforeEach(() => post.mockReset());
  it("erscheint ohne Mailserver", async () => {
    post.mockResolvedValue({ data: { available: false } });
    wrap(<MailUnavailableNotice />);
    expect(await screen.findByText(/does not send e-mails/)).toBeTruthy();
  });
  it("erscheint nicht, wenn Versand moeglich ist", async () => {
    post.mockResolvedValue({ data: { available: true } });
    wrap(<MailUnavailableNotice />);
    await waitFor(() => expect(post).toHaveBeenCalled());
    expect(screen.queryByText(/does not send e-mails/)).toBeNull();
  });
});

describe("Seite E-Mail-Versand", () => {
  beforeEach(() => { post.mockReset(); canSettings = true; });

  it("zeigt Zustand ohne Zugangsdaten und sendet die Testmail", async () => {
    post.mockImplementation(async (url: string) =>
      url.endsWith("/status") ? { data: status() } : { data: { sent: true } });
    wrap(<MailSettings />);
    expect(await screen.findByText("mail.example.org:587")).toBeTruthy();
    expect(screen.getByText("Encryption required (STARTTLS)")).toBeTruthy();
    fireEvent.click(screen.getByText("Send test e-mail to me"));
    expect(await screen.findByText("Test e-mail sent. Check your inbox.")).toBeTruthy();
    expect(post).toHaveBeenCalledWith("/mail-settings/test");
  });

  it("log-Treiber: Warnung, Testknopf gesperrt", async () => {
    post.mockResolvedValue({ data: status({ driver: "log", sends: false, ready: false, host: null, port: null, tls: null, fromAddress: null, warnings: ["log-driver"] }) });
    wrap(<MailSettings />);
    expect(await screen.findByText(WARNINGS["log-driver"].text)).toBeTruthy();
    expect((screen.getByText("Send test e-mail to me").closest("button") as HTMLButtonElement).disabled).toBe(true);
  });

  it("zeigt Fehler des Mailservers", async () => {
    post.mockImplementation(async (url: string) =>
      url.endsWith("/status") ? { data: status() } : { data: { sent: false, reason: "failed", error: "Invalid login: 535" } });
    wrap(<MailSettings />);
    fireEvent.click(await screen.findByText("Send test e-mail to me"));
    expect(await screen.findByText("Invalid login: 535")).toBeTruthy();
    expect(screen.getByText("The mail server did not accept the e-mail.")).toBeTruthy();
  });

  it("ohne Recht kein Abruf", async () => {
    canSettings = false;
    wrap(<MailSettings />);
    await new Promise((r) => setTimeout(r, 50));
    expect(post).not.toHaveBeenCalled();
  });
});
