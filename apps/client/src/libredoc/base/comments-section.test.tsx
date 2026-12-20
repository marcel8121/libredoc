import { MantineProvider } from "@mantine/core";
import { ModalsProvider } from "@mantine/modals";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { currentUserAtom } from "@/features/user/atoms/current-user-atom";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: "de" } }),
}));
vi.mock("@/lib/time", () => ({ timeAgo: () => "vor 1 Minute" }));
vi.mock("@/components/ui/custom-avatar", () => ({ CustomAvatar: ({ name }: { name: string }) => <span data-testid="avatar">{name}</span> }));

const q = vi.hoisted(() => ({
  comments: [] as any[],
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
}));
vi.mock("./queries/card-query", () => ({
  useCardComments: () => ({ data: q.comments }),
  useCommentActions: () => ({
    create: { mutate: q.create, isPending: false },
    update: { mutate: q.update, isPending: false },
    remove: { mutate: q.remove, isPending: false },
  }),
}));

import { CommentsSection } from "./components/card/comments-section";

beforeAll(() => {
  window.matchMedia ??= (media) => ({ media, matches: false, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList;
  (document as any).fonts ??= { addEventListener() {}, removeEventListener() {} };
});
beforeEach(() => {
  q.create.mockReset();
  q.update.mockReset();
  q.remove.mockReset();
  q.comments = [
    { id: "c1", rowId: "r", content: "Mein <b>Text</b>\nzweite Zeile", createdAt: "2026-12-18T10:00:00Z", updatedAt: "2026-12-18T10:00:00Z", author: { id: "me", name: "Ich", avatarUrl: null } },
    { id: "c2", rowId: "r", content: "Fremd", createdAt: "2026-12-18T10:05:00Z", updatedAt: "2026-12-18T10:06:00Z", author: { id: "other", name: "Anna", avatarUrl: null } },
    { id: "c3", rowId: "r", content: "Alt", createdAt: "2026-12-18T09:00:00Z", updatedAt: "2026-12-18T09:00:00Z", author: null },
  ];
});

const show = (props: { canComment: boolean; canModerate: boolean }) => {
  const store = createStore();
  store.set(currentUserAtom, { user: { id: "me" } } as any);
  return render(
    <MantineProvider>
      <ModalsProvider>
        <Provider store={store}>
          <CommentsSection pageId="p" rowId="r" {...props} />
        </Provider>
      </ModalsProvider>
    </MantineProvider>,
  );
};

describe("CommentsSection", () => {
  it("zeigt Kommentare nur als Text, markiert Bearbeitetes und gelöschte Konten", () => {
    show({ canComment: true, canModerate: false });
    expect(screen.getByText(/Mein <b>Text<\/b>/)).toBeTruthy();
    expect(document.querySelector("b")).toBeNull();
    expect(screen.getByText(/edited/)).toBeTruthy();
    expect(screen.getAllByText("Deleted user").length).toBeGreaterThan(0);
  });

  it("Bearbeiten nur für eigene, Löschen für eigene; fremde nur mit Moderationsrecht", () => {
    const view = show({ canComment: true, canModerate: false });
    expect(screen.getAllByRole("button", { name: "Edit comment" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Delete comment" })).toHaveLength(1);
    view.unmount();
    show({ canComment: true, canModerate: true });
    expect(screen.getAllByRole("button", { name: "Delete comment" })).toHaveLength(3);
    expect(screen.getAllByRole("button", { name: "Edit comment" })).toHaveLength(1);
  });

  it("ohne Kommentarrecht gibt es kein Eingabefeld", () => {
    show({ canComment: false, canModerate: false });
    expect(screen.queryByLabelText("Write a comment")).toBeNull();
  });

  it("neuer Kommentar: Speichern-Knopf erst bei Text, Strg+Enter sendet getrimmt", () => {
    show({ canComment: true, canModerate: false });
    const box = screen.getByLabelText("Write a comment");
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    fireEvent.change(box, { target: { value: "  Hallo  " } });
    fireEvent.keyDown(box, { key: "Enter", ctrlKey: true });
    expect(q.create).toHaveBeenCalledTimes(1);
    expect(q.create.mock.calls[0][0]).toBe("Hallo");
  });

  it("bearbeiten speichert den neuen Text", () => {
    show({ canComment: true, canModerate: false });
    fireEvent.click(screen.getByRole("button", { name: "Edit comment" }));
    const box = screen.getAllByLabelText("Edit comment").find((e) => e.tagName === "TEXTAREA")!;
    fireEvent.change(box, { target: { value: "geändert " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(q.update.mock.calls[0][0]).toEqual({ commentId: "c1", content: "geändert" });
  });

  it("löschen fragt nach und löscht dann", async () => {
    show({ canComment: true, canModerate: false });
    fireEvent.click(screen.getByRole("button", { name: "Delete comment" }));
    const confirm = await screen.findByRole("button", { name: "Delete" });
    expect(q.remove).not.toHaveBeenCalled();
    fireEvent.click(confirm);
    await waitFor(() => expect(q.remove.mock.calls[0][0]).toBe("c1"));
  });
});
