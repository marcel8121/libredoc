import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import { csvFileName, importBaseCsv, CSV_MAX_BYTES } from "./services/csv-service";
import { CsvExportButton } from "./components/csv-export-button";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
const post = vi.fn();
vi.mock("@/lib/api-client", () => ({ default: { post: (...a: any[]) => post(...a) } }));
let exportDisabled = false;
vi.mock("@/libredoc/security/hooks/use-export-disabled", () => ({
  useExportDisabled: () => ({ exportDisabled, exportDisabledLabel: exportDisabled ? "Export has been disabled by an administrator" : null }),
}));
const notify = vi.fn();
vi.mock("@mantine/notifications", () => ({ notifications: { show: (...a: any[]) => notify(...a) } }));

beforeAll(() => {
  window.matchMedia ??= (media) =>
    ({ media, matches: false, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false }) as MediaQueryList;
});

describe("csvFileName", () => {
  it("entfernt Pfad- und Sonderzeichen", () => {
    expect(csvFileName("../../etc/passwd")).toBe("....etcpasswd.csv");
    expect(csvFileName('Aufgaben: "Q4" <neu>')).toBe("Aufgaben Q4 neu.csv");
    expect(csvFileName("a\nb")).toBe("ab.csv");
  });
  it("Ersatzname bei leerem Titel", () => {
    expect(csvFileName("")).toBe("base.csv");
    expect(csvFileName(null)).toBe("base.csv");
    expect(csvFileName("///")).toBe("base.csv");
  });
  it("begrenzt die Laenge", () => {
    expect(csvFileName("x".repeat(500)).length).toBe(104);
  });
});

describe("importBaseCsv", () => {
  beforeEach(() => post.mockReset());
  it("sendet den Bereich VOR der Datei (sonst sieht ihn der Server nicht)", async () => {
    post.mockResolvedValue({ data: { id: "x", slugId: "s", spaceId: "sp", rows: 1, columns: 1 } });
    const file = new File(["a;b\n1;2"], "daten.csv", { type: "text/csv" });
    await importBaseCsv(file, { spaceId: "sp-1" });
    const [url, fd] = post.mock.calls[0];
    expect(url).toBe("/bases/import-csv");
    expect(Array.from((fd as FormData).keys())).toEqual(["spaceId", "file"]);
    expect((fd as FormData).get("spaceId")).toBe("sp-1");
  });
  it("Grenze 5 MB", () => expect(CSV_MAX_BYTES).toBe(5 * 1024 * 1024));
});

describe("CsvExportButton", () => {
  beforeEach(() => { post.mockReset(); notify.mockReset(); exportDisabled = false; });

  it("laedt die Datei mit dem gewaehlten Trennzeichen", async () => {
    post.mockResolvedValue({ data: new Blob(["a;b"]) });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    (URL as any).createObjectURL = vi.fn(() => "blob:x");
    (URL as any).revokeObjectURL = vi.fn();
    render(<MantineProvider><CsvExportButton pageId="p1" spaceId="s1" title="Aufgaben" /></MantineProvider>);
    fireEvent.click(screen.getByLabelText("Export as CSV"));
    fireEvent.click(await screen.findByText("Comma-separated"));
    await waitFor(() => expect(post).toHaveBeenCalledWith("/bases/export-csv", { pageId: "p1", delimiter: "comma" }, { responseType: "blob" }));
    await waitFor(() => expect(click).toHaveBeenCalled());
    click.mockRestore();
  });

  it("ist bei gesperrtem Export nicht bedienbar", async () => {
    exportDisabled = true;
    render(<MantineProvider><CsvExportButton pageId="p1" spaceId="s1" title="Aufgaben" /></MantineProvider>);
    const button = screen.getByLabelText("Export as CSV");
    expect(button.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(button);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText("Comma-separated")).toBeNull();
    expect(post).not.toHaveBeenCalled();
  });

  it("zeigt die Fehlermeldung des Servers (auch aus einem Blob)", async () => {
    post.mockRejectedValue({ response: { data: new Blob([JSON.stringify({ message: "Export has been disabled by an administrator" })]) } });
    render(<MantineProvider><CsvExportButton pageId="p1" spaceId="s1" title="Aufgaben" /></MantineProvider>);
    fireEvent.click(screen.getByLabelText("Export as CSV"));
    fireEvent.click(await screen.findByText("Semicolon-separated (Excel, German)"));
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.objectContaining({ color: "red", message: "Export has been disabled by an administrator" })));
  });
});
