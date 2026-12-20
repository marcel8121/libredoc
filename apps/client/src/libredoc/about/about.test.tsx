import { describe, it, expect, vi, beforeAll, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import { MemoryRouter } from "react-router-dom";
import AboutLibreDoc, { sourceUrl } from "./about";
import AppVersion from "@/components/settings/app-version.tsx";
import { LIBREDOC_VERSION, PROJECT_URL, UPSTREAM_VERSION } from "@/libredoc/branding/brand.ts";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, string>) => k.replace(/\{\{(\w+)\}\}/g, (_m, key) => String(o?.[key] ?? "")),
  }),
}));
vi.mock("@/components/settings/settings-title.tsx", () => ({ default: ({ title }: any) => <h1>{title}</h1> }));
vi.mock("@/components/ui/document-title.tsx", () => ({ DocumentTitle: () => null }));

beforeAll(() => {
  window.matchMedia ??= (media) =>
    ({ media, matches: false, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false }) as MediaQueryList;
});
afterEach(() => { delete (window as any).CONFIG; });

const wrap = (ui: React.ReactNode) => render(<MantineProvider><MemoryRouter>{ui}</MemoryRouter></MantineProvider>);

describe("Ueber LibreDoc", () => {
  it("zeigt Version, Kernversion, Autor und Links", () => {
    wrap(<AboutLibreDoc />);
    expect(screen.getByText(`v${LIBREDOC_VERSION}`)).toBeTruthy();
    expect(screen.getByText(new RegExp(`Docmost core ${UPSTREAM_VERSION.replace(/\./g, "\\.")}`))).toBeTruthy();
    expect(screen.getAllByText(/marcel8121/).length).toBeGreaterThan(0);
    const links = Array.from(document.querySelectorAll("a")).map((a) => a.getAttribute("href"));
    expect(links).toContain("https://github.com/marcel8121");
    expect(links).toContain(PROJECT_URL);
    expect(links).toContain("https://www.gnu.org/licenses/agpl-3.0.html");
  });
  it("beschreibt das Projekt als Privacy-first-Fork ohne Bezahlschranke und Telemetrie, ohne Verweis auf einen Einsatzbereich", () => {
    wrap(<AboutLibreDoc />);
    const text = document.body.textContent ?? "";
    expect(text).toMatch(/no paywall, no license key and no telemetry/);
    expect(text).toMatch(/privacy first/);
    expect(text).not.toMatch(/public sector|öffentlich/i);
  });
  it("externe Links oeffnen sicher in neuem Tab", () => {
    wrap(<AboutLibreDoc />);
    for (const a of Array.from(document.querySelectorAll("a[target=_blank]"))) {
      expect(a.getAttribute("rel")).toContain("noopener");
      expect(a.getAttribute("rel")).toContain("noreferrer");
    }
  });
  it("Quellcode-Link: Betriebsvorgabe, aber nur http(s)", () => {
    expect(sourceUrl()).toBe(PROJECT_URL);
    (window as any).CONFIG = { LIBREDOC_SOURCE_URL: "https://git.example.org/x/libredoc" };
    expect(sourceUrl()).toBe("https://git.example.org/x/libredoc");
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "ftp://x", "kein url", ""]) {
      (window as any).CONFIG = { LIBREDOC_SOURCE_URL: bad };
      expect(sourceUrl()).toBe(PROJECT_URL);
    }
  });
});

describe("Seitenleisten-Fuss", () => {
  it("zeigt nur LibreDoc mit Version und verweist auf die Ueber-Seite, ohne Docmost-Version", () => {
    wrap(<AppVersion />);
    const a = screen.getByText(`LibreDoc v${LIBREDOC_VERSION}`).closest("a")!;
    expect(a.getAttribute("href")).toBe("/settings/about");
    expect(document.body.textContent).not.toMatch(/Docmost/);
    expect(a.getAttribute("target")).toBeNull();
  });
});
