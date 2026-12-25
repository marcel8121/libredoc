import { describe, it, expect, vi, afterEach, beforeAll, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import { MemoryRouter } from "react-router-dom";
import AboutLibreDoc from "./about";
import { isNewer } from "./update-check";
import AppVersion from "@/components/settings/app-version.tsx";
import { LIBREDOC_VERSION, PROJECT_URL, UPSTREAM_VERSION } from "@/libredoc/branding/brand.ts";

const mocks = vi.hoisted(() => ({ post: vi.fn(), can: vi.fn() }));
vi.mock("@/lib/api-client", () => ({ default: { post: mocks.post } }));
vi.mock("@/hooks/use-user-role.tsx", () => ({ default: () => ({ can: mocks.can }) }));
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
beforeEach(() => {
  mocks.post.mockReset();
  mocks.can.mockReturnValue(true);
});
afterEach(() => vi.unstubAllEnvs());

const wrap = (ui: React.ReactNode) => render(<MantineProvider><MemoryRouter>{ui}</MemoryRouter></MantineProvider>);
const answer = (latestVersion: string) => ({ data: { latestVersion, releaseUrl: `${PROJECT_URL}/releases/tag/v${latestVersion}` } });
const check = () => fireEvent.click(screen.getByRole("button", { name: "Check for updates" }));

describe("About page", () => {
  it("shows the facts and requests nothing", () => {
    wrap(<AboutLibreDoc />);
    expect(screen.getByText(`v${LIBREDOC_VERSION}`)).toBeTruthy();
    expect(screen.getByText(new RegExp(`Docmost core ${UPSTREAM_VERSION.replace(/\./g, "\\.")}`))).toBeTruthy();
    const links = Array.from(document.querySelectorAll("a"));
    const hrefs = links.map((a) => a.getAttribute("href"));
    expect(hrefs.filter((h) => h === PROJECT_URL)).toHaveLength(1);
    expect(hrefs).toContain("https://github.com/marcel8121");
    expect(hrefs).toContain("https://www.gnu.org/licenses/agpl-3.0.html");
    for (const a of links) expect(a.getAttribute("rel")).toBe("noopener noreferrer");
    expect(document.querySelector("ul")).toBeNull();
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it("warns only in an edge build", () => {
    vi.stubEnv("VITE_BUILD_VERSION", LIBREDOC_VERSION);
    const release = wrap(<AboutLibreDoc />);
    expect(screen.queryByText("You are using an edge build")).toBeNull();
    release.unmount();
    vi.stubEnv("VITE_BUILD_VERSION", "edge-0123abcd");
    wrap(<AboutLibreDoc />);
    expect(screen.getByText("You are using an edge build")).toBeTruthy();
    expect(screen.getByText(/\(edge-0123abcd\)/)).toBeTruthy();
  });

  it("hides the update check without the settings permission", () => {
    mocks.can.mockReturnValue(false);
    wrap(<AboutLibreDoc />);
    expect(screen.queryByRole("button", { name: "Check for updates" })).toBeNull();
  });

  it("reports an up to date installation", async () => {
    mocks.post.mockResolvedValue(answer(LIBREDOC_VERSION));
    wrap(<AboutLibreDoc />);
    check();
    await waitFor(() => expect(screen.getByText("You are up to date.")).toBeTruthy());
    expect(mocks.post).toHaveBeenCalledWith("/libredoc/update-check");
  });

  it("links the release notes of a newer version", async () => {
    mocks.post.mockResolvedValue(answer("99.0.0"));
    wrap(<AboutLibreDoc />);
    check();
    await waitFor(() => expect(screen.getByText(/Version 99\.0\.0 is available/)).toBeTruthy());
    expect(screen.getByRole("link", { name: /Release notes/ }).getAttribute("href")).toBe(`${PROJECT_URL}/releases/tag/v99.0.0`);
  });

  it("explains a failure", async () => {
    mocks.post.mockRejectedValue(new Error("502"));
    wrap(<AboutLibreDoc />);
    check();
    await waitFor(() => expect(screen.getByText(/GitHub could not be reached/)).toBeTruthy());
  });

  it("does not blame the connection for an unusable answer", async () => {
    mocks.post.mockRejectedValue({ response: { status: 502, data: { code: "UPDATE_CHECK_UNUSABLE_ANSWER" } } });
    wrap(<AboutLibreDoc />);
    check();
    await waitFor(() => expect(screen.getByText(/GitHub gave no usable answer/)).toBeTruthy());
    expect(screen.queryByText(/could not be reached/)).toBeNull();
  });

  it("compares versions numerically", () => {
    expect(isNewer("1.1.27", "1.1.9")).toBe(true);
    expect(isNewer("1.1.9", "1.1.27")).toBe(false);
    expect(isNewer("1.2.0", "1.1.99")).toBe(true);
    expect(isNewer("1.1.27", "1.1.27")).toBe(false);
  });
});

describe("Sidebar footer", () => {
  it("shows only LibreDoc with its version and links to the about page", () => {
    wrap(<AppVersion />);
    const a = screen.getByText(`LibreDoc v${LIBREDOC_VERSION}`).closest("a")!;
    expect(a.getAttribute("href")).toBe("/settings/about");
    expect(document.body.textContent).not.toMatch(/Docmost/);
    expect(a.getAttribute("target")).toBeNull();
  });
});
