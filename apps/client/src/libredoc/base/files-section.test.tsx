import { MantineProvider } from "@mantine/core";
import { ModalsProvider } from "@mantine/modals";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { currentUserAtom } from "@/features/user/atoms/current-user-atom";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) => k.replace(/\{\{(\w+)\}\}/g, (_m, key) => String(o?.[key] ?? "")),
    i18n: { language: "de" },
  }),
}));
vi.mock("@/lib/time", () => ({ timeAgo: () => "vor 1 Minute" }));

const q = vi.hoisted(() => ({
  files: [] as any[],
  upload: vi.fn(),
  remove: vi.fn(),
}));
vi.mock("./queries/card-query", () => ({
  useCardFiles: () => ({ data: q.files }),
  useFileActions: () => ({
    upload: { mutateAsync: q.upload, isPending: false },
    remove: { mutate: q.remove, isPending: false },
  }),
}));

import { FilesSection, formatFileSize } from "./components/card/files-section";

beforeAll(() => {
  window.matchMedia ??= (media) => ({ media, matches: false, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList;
});
beforeEach(() => {
  q.upload.mockReset().mockResolvedValue({});
  q.remove.mockReset();
  q.files = [
    { id: "a1", fileName: "Plan <b>1</b>.pdf", fileSize: 2048, mimeType: "application/pdf", fileExt: ".pdf", createdAt: "2026-12-18T10:00:00Z", creator: { id: "me", name: "Ich" }, url: "/api/files/a1/Plan.pdf" },
    { id: "a2", fileName: "Foto.png", fileSize: 4096, mimeType: "image/png", fileExt: ".PNG", createdAt: "2026-12-18T10:00:00Z", creator: { id: "other", name: "Anna" }, url: "/api/files/a2/Foto.png" },
  ];
});

const show = (editable: boolean) => {
  const store = createStore();
  store.set(currentUserAtom, { user: { id: "me" } } as any);
  return render(
    <MantineProvider>
      <ModalsProvider>
        <Provider store={store}>
          <FilesSection pageId="p" rowId="r" editable={editable} />
        </Provider>
      </ModalsProvider>
    </MantineProvider>,
  );
};

describe("FilesSection", () => {
  it("listet Dateien mit Größe und Uploader; Namen sind nur Text; nur Bilder bekommen eine Vorschau", () => {
    const view = show(true);
    expect(screen.getByText("Plan <b>1</b>.pdf")).toBeTruthy();
    expect(document.querySelector("b")).toBeNull();
    const link = screen.getByText("Foto.png").closest("a")!;
    expect(link.getAttribute("href")).toBe("/api/files/a2/Foto.png");
    expect(link.getAttribute("download")).toBe("Foto.png");
    expect(view.container.querySelectorAll("img")).toHaveLength(1);
    expect(view.container.querySelector("img")!.getAttribute("src")).toBe("/api/files/a2/Foto.png");
    expect(screen.getByText(/Anna/)).toBeTruthy();
  });

  it("hochladen: mehrere Dateien nacheinander", async () => {
    const view = show(true);
    const input = view.container.querySelector("input[type=file]") as HTMLInputElement;
    expect(input.multiple).toBe(true);
    const f1 = new File(["a"], "a.txt");
    const f2 = new File(["b"], "b.txt");
    fireEvent.change(input, { target: { files: [f1, f2] } });
    await waitFor(() => expect(q.upload).toHaveBeenCalledTimes(2));
    expect(q.upload.mock.calls.map((c) => (c[0] as File).name)).toEqual(["a.txt", "b.txt"]);
  });

  it("ein fehlgeschlagener Upload stoppt die weiteren nicht", async () => {
    q.upload.mockReset().mockRejectedValueOnce(new Error("zu groß")).mockResolvedValue({});
    const view = show(true);
    const input = view.container.querySelector("input[type=file]") as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(["a"], "a.txt"), new File(["b"], "b.txt")] } });
    await waitFor(() => expect(q.upload).toHaveBeenCalledTimes(2));
  });

  it("entfernen fragt nach; Bearbeiter dürfen alle entfernen", async () => {
    show(true);
    expect(screen.getAllByRole("button", { name: /Delete file / })).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Delete file Foto.png" }));
    expect(q.remove).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    await waitFor(() => expect(q.remove.mock.calls[0][0]).toBe("a2"));
  });

  it("im Lesemodus nur eigene Dateien entfernbar, kein Hochladen; ohne Dateien nichts", () => {
    const view = show(false);
    expect(screen.queryByRole("button", { name: "Add attachment" })).toBeNull();
    expect(screen.getAllByRole("button", { name: /Delete file / })).toHaveLength(1);
    expect(screen.getByRole("button", { name: /Delete file Plan/ })).toBeTruthy();
    view.unmount();
    q.files = [];
    const empty = show(false);
    expect(empty.container.querySelector("section")).toBeNull();
  });
});

describe("formatFileSize", () => {
  it("zeigt kleine Dateien in Byte und grosse wie im Rest der Anwendung", () => {
    expect(formatFileSize(0)).toBe("0 B");
    expect(formatFileSize(30)).toBe("30 B");
    expect(formatFileSize(1023)).toBe("1023 B");
    expect(formatFileSize(2048)).toBe("2.0 KB");
    expect(formatFileSize(5 * 1024 * 1024)).toBe("5 MB");
    expect(formatFileSize(-5)).toBe("0 B");
  });
});

