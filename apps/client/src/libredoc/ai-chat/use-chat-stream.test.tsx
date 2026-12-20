import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

vi.mock("@/lib/api-client", () => ({ default: {} }));
const send = vi.hoisted(() => vi.fn());
vi.mock("./services/ai-chat-service", () => ({ sendChatMessage: send }));

import { useChatStream } from "./hooks/use-chat-stream";

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

const source = { id: "p1", slugId: "s1", title: "Seite", spaceSlug: "a", icon: null };

beforeEach(() => {
  send.mockReset();
});

describe("useChatStream", () => {
  it("sammelt Frage, Quellen und Antwort und meldet das neue Gespräch", async () => {
    send.mockImplementation(async (_p, onEvent) => {
      onEvent({ type: "chat_created", chatId: "c1" });
      onEvent({ type: "sources", sources: [source] });
      onEvent({ type: "content", text: "Das " });
      onEvent({ type: "content", text: "gilt [1]." });
      onEvent({ type: "done", messageId: "m2" });
    });
    const onChatCreated = vi.fn();
    const { result } = renderHook(() => useChatStream({ onChatCreated, contextPageId: "pg" }), { wrapper });
    await act(() => result.current.sendMessage("  Was gilt? "));

    expect(send.mock.calls[0][0]).toEqual({ chatId: undefined, content: "Was gilt?", contextPageId: "pg" });
    expect(onChatCreated).toHaveBeenCalledWith("c1");
    expect(result.current.isStreaming).toBe(false);
    expect(result.current.messages.map((m) => [m.role, m.content])).toEqual([
      ["user", "Was gilt?"],
      ["assistant", "Das gilt [1]."],
    ]);
    expect(result.current.messages[1].id).toBe("m2");
    expect(result.current.messages[1].metadata?.sources).toEqual([source]);
  });

  it("Rückfragen gehen in dasselbe Gespräch", async () => {
    send.mockImplementation(async (_p, onEvent) => {
      onEvent({ type: "chat_created", chatId: "c1" });
      onEvent({ type: "content", text: "ok" });
    });
    const { result } = renderHook(() => useChatStream(), { wrapper });
    await act(() => result.current.sendMessage("Eins"));
    send.mockImplementation(async (_p, onEvent) => onEvent({ type: "content", text: "ok2" }));
    await act(() => result.current.sendMessage("Zwei"));
    expect(send.mock.calls[1][0].chatId).toBe("c1");
    expect(result.current.messages).toHaveLength(4);
  });

  it("lädt ein in dieser Sitzung entstandenes Gespräch nicht vom Server nach (würde die Anzeige überschreiben)", async () => {
    send.mockImplementation(async (_p, onEvent) => {
      onEvent({ type: "chat_created", chatId: "c1" });
      onEvent({ type: "content", text: "lokal" });
    });
    const { result, rerender } = renderHook(({ chatId }) => useChatStream({ chatId }), { wrapper, initialProps: { chatId: undefined as string | undefined } });
    await act(() => result.current.sendMessage("Frage"));
    rerender({ chatId: "c1" }); // Adresse folgt dem neuen Gespräch
    act(() => result.current.hydrateFromServer("c1", []));
    expect(result.current.messages).toHaveLength(2);
  });

  it("zeigt beim Öffnen eines anderen Gesprächs dessen Nachrichten und verwirft die alten", async () => {
    const { result, rerender } = renderHook(({ chatId }) => useChatStream({ chatId }), { wrapper, initialProps: { chatId: "a" as string | undefined } });
    const msg = (id: string) => ({ id, chatId: "b", role: "user" as const, content: id, metadata: null, createdAt: "" });
    act(() => result.current.hydrateFromServer("a", [msg("alt")]));
    expect(result.current.messages).toHaveLength(1);
    rerender({ chatId: "b" });
    await waitFor(() => expect(result.current.messages).toHaveLength(0));
    act(() => result.current.hydrateFromServer("a", [msg("spät")])); // Antwort für das alte Gespräch kommt zu spät
    expect(result.current.messages).toHaveLength(0);
    act(() => result.current.hydrateFromServer("b", [msg("neu")]));
    expect(result.current.messages.map((m) => m.content)).toEqual(["neu"]);
  });

  it("zeigt Fehler an und behält schon empfangenen Text", async () => {
    send.mockImplementation(async (_p, onEvent) => {
      onEvent({ type: "content", text: "Anfang" });
      onEvent({ type: "error", message: "Der Dienst ist nicht erreichbar" });
    });
    const { result } = renderHook(() => useChatStream(), { wrapper });
    await act(() => result.current.sendMessage("Frage"));
    expect(result.current.error).toBe("Der Dienst ist nicht erreichbar");
    expect(result.current.messages[1].content).toBe("Anfang");
  });

  it("Fehler vor dem Strom (z. B. 403) erscheinen als Meldung", async () => {
    send.mockRejectedValue(new Error("The AI chat is turned off"));
    const { result } = renderHook(() => useChatStream(), { wrapper });
    await act(() => result.current.sendMessage("Frage"));
    expect(result.current.error).toBe("The AI chat is turned off");
    expect(result.current.isStreaming).toBe(false);
  });

  it("Stopp bricht ab, ohne Fehler, und behält den Teiltext", async () => {
    send.mockImplementation(
      (_p, onEvent, signal: AbortSignal) =>
        new Promise<void>((_resolve, reject) => {
          onEvent({ type: "content", text: "Teil" });
          signal.addEventListener("abort", () => reject(new DOMException("abort", "AbortError")));
        }),
    );
    const { result } = renderHook(() => useChatStream(), { wrapper });
    let p!: Promise<void>;
    act(() => {
      p = result.current.sendMessage("Frage");
    });
    await waitFor(() => expect(result.current.streamingContent).toBe("Teil"));
    act(() => result.current.stopGeneration());
    await act(() => p);
    expect(result.current.error).toBeNull();
    expect(result.current.isStreaming).toBe(false);
    expect(result.current.messages[1].content).toBe("Teil");
  });

  it("zwei Fragen gleichzeitig gehen nicht, leere Fragen werden nicht gesendet", async () => {
    send.mockImplementation(() => new Promise(() => {}));
    const { result } = renderHook(() => useChatStream(), { wrapper });
    await act(() => result.current.sendMessage("   "));
    expect(send).not.toHaveBeenCalled();
    act(() => void result.current.sendMessage("Eins"));
    await act(() => result.current.sendMessage("Zwei"));
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("neues Gespräch (startNew) beginnt ohne die alte Kennung", async () => {
    send.mockImplementation(async (_p, onEvent) => {
      onEvent({ type: "chat_created", chatId: "c1" });
      onEvent({ type: "content", text: "ok" });
    });
    const { result } = renderHook(() => useChatStream(), { wrapper });
    await act(() => result.current.sendMessage("Eins"));
    act(() => result.current.startNew());
    expect(result.current.messages).toHaveLength(0);
    await act(() => result.current.sendMessage("Zwei"));
    expect(send.mock.calls[1][0].chatId).toBeUndefined();
  });
});
