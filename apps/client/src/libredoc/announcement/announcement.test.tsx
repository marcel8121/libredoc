import { MantineProvider } from "@mantine/core";
import { render } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { AnnouncementBar, LinkifiedText } from "./components/announcement-banners";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (k: string) => k }) }));

beforeAll(() => {
  window.matchMedia ??= (media) =>
    ({ media, matches: false, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false }) as MediaQueryList;
});

const wrap = (ui: React.ReactNode) => render(<MantineProvider>{ui}</MantineProvider>);

describe("announcement is rendered as text only", () => {
  it("turns only https addresses into links", () => {
    const { container } = wrap(
      <LinkifiedText text="Siehe https://example.org/a und http://unsicher.example und javascript:alert(1) fertig" />,
    );
    const links = Array.from(container.querySelectorAll("a"));
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["https://example.org/a"]);
    expect(links[0].getAttribute("rel")).toContain("noopener");
    expect(container.textContent).toContain("http://unsicher.example");
    expect(container.textContent).toContain("javascript:alert(1)");
  });

  it("does not render HTML in the text as HTML", () => {
    const { container } = wrap(
      <AnnouncementBar
        announcement={{ title: "<b>Titel</b>", textContent: '<img src=x onerror="alert(1)"> <script>x</script>', color: "red", isDismissible: false }}
      />,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
    expect(container.textContent).toContain('<img src=x onerror="alert(1)">');
    expect(container.textContent).toContain("<b>Titel</b>");
  });

  it("shows the close button only when dismissing is allowed", () => {
    const a = { title: "t", textContent: "", color: "blue" as const, isDismissible: true };
    expect(wrap(<AnnouncementBar announcement={a} onDismiss={() => {}} />).container.querySelector("button")).not.toBeNull();
    expect(wrap(<AnnouncementBar announcement={{ ...a, isDismissible: false }} onDismiss={() => {}} />).container.querySelectorAll("button").length).toBe(0);
  });
});
