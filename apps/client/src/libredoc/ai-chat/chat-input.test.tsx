import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi, beforeAll } from "vitest";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
vi.mock("@/libredoc/ai/hooks/use-ai-allowed", () => ({ useAiChatStatus: () => ({ level: "local", notice: "" }) }));

import ChatInput from "./components/chat-input";

beforeAll(() => {
  window.matchMedia ??= (media) => ({ media, matches: false, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList;
});

const setup = (props: Partial<Parameters<typeof ChatInput>[0]> = {}) => {
  const onSend = vi.fn();
  const onStop = vi.fn();
  render(
    <MantineProvider>
      <ChatInput isStreaming={false} onSend={onSend} onStop={onStop} {...props} />
    </MantineProvider>,
  );
  return { onSend, onStop, box: screen.getByLabelText("Your question") as HTMLTextAreaElement };
};

describe("ChatInput", () => {
  it("Enter sendet, Umschalt+Enter macht einen Zeilenumbruch, leere Eingabe wird nicht gesendet", () => {
    const { onSend, box } = setup();
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.change(box, { target: { value: "Frage" } });
    fireEvent.keyDown(box, { key: "Enter", shiftKey: true });
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onSend).toHaveBeenCalledWith("Frage");
    expect(box.value).toBe("");
  });

  it("sendet nicht während der Eingabe per Eingabemethode (IME)", () => {
    const { onSend, box } = setup();
    fireEvent.change(box, { target: { value: "かな" } });
    fireEvent.compositionStart(box);
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onSend).not.toHaveBeenCalled();
  });

  it("zeigt während der Antwort einen Stopp-Knopf und sendet nicht", () => {
    const { onSend, onStop, box } = setup({ isStreaming: true });
    fireEvent.change(box, { target: { value: "Frage" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(onStop).toHaveBeenCalled();
  });

  it("begrenzt die Länge und zeigt den Hinweis zum Datenschutz", () => {
    const { box } = setup();
    expect(box.maxLength).toBe(2000);
    expect(screen.getByText(/AI service of your organization/)).toBeTruthy();
  });
});
