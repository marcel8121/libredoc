import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MantineProvider, Menu } from "@mantine/core";
import { ModalsProvider } from "@mantine/modals";
import { reportFileName } from "./subject-report";
import { SubjectReportItem } from "./subject-report-item";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string, o?: any) => (o?.name ? k.replace("{{name}}", o.name) : k) }),
}));

const post = vi.fn();
vi.mock("@/lib/api-client", () => ({ default: { post: (...a: any[]) => post(...a) } }));

beforeAll(() => {
  window.matchMedia ??= (media) =>
    ({ media, matches: false, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false }) as MediaQueryList;
});

describe("reportFileName", () => {
  it("nutzt nur Kennung und Datum", () => {
    const n = reportFileName("0194a1b2-1111-7000-8000-abcdefabcdef", new Date("2026-12-15T10:00:00Z"));
    expect(n).toBe("subject-report-0194a1b2-1111-7000-8000-abcdefabcdef-2026-12-15.json");
  });
  it("entfernt Sonderzeichen", () => {
    expect(reportFileName("../../etc/passwd", new Date("2026-01-01T00:00:00Z"))).toBe("subject-report-etcpasswd-2026-01-01.json");
  });
});

function renderItem(props: any) {
  return render(
    <MantineProvider>
      <ModalsProvider>
        <Menu opened>
          <Menu.Dropdown>
            <SubjectReportItem userId="u1" name="Anna" {...props} />
          </Menu.Dropdown>
        </Menu>
      </ModalsProvider>
    </MantineProvider>,
  );
}

describe("SubjectReportItem", () => {
  beforeEach(() => post.mockReset());

  it("fragt vor dem Abruf nach und ruft dann den Endpunkt auf", async () => {
    post.mockResolvedValue({ data: { report: "subject-access" } });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    (URL as any).createObjectURL = vi.fn(() => "blob:x");
    (URL as any).revokeObjectURL = vi.fn();
    renderItem({});
    fireEvent.click(await screen.findByText("Subject access report"));
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByText("Download report"));
    await vi.waitFor(() => expect(post).toHaveBeenCalledWith("/privacy/subject-report", { userId: "u1" }));
    await vi.waitFor(() => expect(click).toHaveBeenCalled());
    click.mockRestore();
  });

  it("wird fuer geloeschte Konten nicht angezeigt", () => {
    renderItem({ deleted: true });
    expect(screen.queryByText("Subject access report")).toBeNull();
  });
});
