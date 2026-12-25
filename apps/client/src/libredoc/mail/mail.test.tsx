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
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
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
  tls: "starttls-required", hasCredentials: true, blockedDomains: [], warnings: [], managedByServer: false,
  settings: { host: "mail.example.org", port: 587, encryption: "starttls", username: "svc", fromAddress: "libredoc@example.org", fromName: "LibreDoc", hasPassword: true },
  ...o,
});

describe("Notice in the notification settings", () => {
  beforeEach(() => post.mockReset());
  it("appears without a mail server", async () => {
    post.mockResolvedValue({ data: { available: false } });
    wrap(<MailUnavailableNotice />);
    expect(await screen.findByText(/does not send e-mails/)).toBeTruthy();
  });
  it("does not appear when mail can be sent", async () => {
    post.mockResolvedValue({ data: { available: true } });
    wrap(<MailUnavailableNotice />);
    await waitFor(() => expect(post).toHaveBeenCalled());
    expect(screen.queryByText(/does not send e-mails/)).toBeNull();
  });
});

describe("Mail settings page", () => {
  beforeEach(() => { post.mockReset(); canSettings = true; });

  it("shows the saved form and sends the test e-mail", async () => {
    post.mockImplementation(async (url: string) =>
      url.endsWith("/status") ? { data: status() } : { data: { sent: true } });
    wrap(<MailSettings />);
    expect(((await screen.findByLabelText("Mail server")) as HTMLInputElement).value).toBe("mail.example.org");
    fireEvent.click(screen.getByText("Send test e-mail to me"));
    expect(await screen.findByText("Test e-mail sent. Check your inbox.")).toBeTruthy();
    expect(post).toHaveBeenCalledWith("/mail-settings/test");
  });

  it("asks for the password again when the address changes, then saves", async () => {
    post.mockResolvedValue({ data: status() });
    wrap(<MailSettings />);
    fireEvent.change(await screen.findByLabelText("Mail server"), { target: { value: "new.example.org" } });
    expect(screen.getByText("The server address was changed. Enter the password again.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "pw" } });
    fireEvent.click(screen.getByText("Save"));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith("/mail-settings/update", expect.objectContaining({ host: "new.example.org", port: 587, password: "pw" })));
  });

  it("is read-only when set by the server", async () => {
    post.mockResolvedValue({ data: status({ managedByServer: true }) });
    wrap(<MailSettings />);
    expect(await screen.findByText("Set by the server configuration (.env)")).toBeTruthy();
    expect((screen.getByLabelText("Mail server") as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByText("Save")).toBeNull();
  });

  it("log driver: warning, test button disabled", async () => {
    post.mockResolvedValue({ data: status({ driver: "log", sends: false, ready: false, host: null, port: null, tls: null, fromAddress: null, warnings: ["log-driver"] }) });
    wrap(<MailSettings />);
    expect(await screen.findByText(WARNINGS["log-driver"].text)).toBeTruthy();
    expect((screen.getByText("Send test e-mail to me").closest("button") as HTMLButtonElement).disabled).toBe(true);
  });

  it("shows mail server errors", async () => {
    post.mockImplementation(async (url: string) =>
      url.endsWith("/status") ? { data: status() } : { data: { sent: false, reason: "failed", error: "Invalid login: 535" } });
    wrap(<MailSettings />);
    fireEvent.click(await screen.findByText("Send test e-mail to me"));
    expect(await screen.findByText("Invalid login: 535")).toBeTruthy();
    expect(screen.getByText("The mail server did not accept the e-mail.")).toBeTruthy();
  });

  it("does not fetch without permission", async () => {
    canSettings = false;
    wrap(<MailSettings />);
    await new Promise((r) => setTimeout(r, 50));
    expect(post).not.toHaveBeenCalled();
  });
});
