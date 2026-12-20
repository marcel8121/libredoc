import { afterEach, describe, expect, it, vi } from "vitest";
import { stripUnsafeMarkdown } from "./components/editor/ai-menu/ai-menu";
import { streamAiText } from "./services/ai-service";

vi.mock("@/lib/api-client", () => ({ default: {} }));
vi.mock("@docmost/editor-ext", () => ({ markdownToHtml: (s: string) => s }));

const streamOf = (...parts: string[]) =>
  new ReadableStream({
    start(c) {
      const enc = new TextEncoder();
      parts.forEach((p) => c.enqueue(enc.encode(p)));
      c.close();
    },
  });

afterEach(() => vi.unstubAllGlobals());

describe("Antwort der KI wird entschärft", () => {
  it("entfernt Bilder und rohes HTML", () => {
    expect(stripUnsafeMarkdown("Hallo ![Logo](https://evil.example/p.png?d=geheim) Welt")).toBe("Hallo Logo Welt");
    expect(stripUnsafeMarkdown('a <img src="https://x"> b <script>x</script>')).toBe("a  b x");
    expect(stripUnsafeMarkdown("[Link](https://a.example) **fett**")).toBe("[Link](https://a.example) **fett**");
  });
});

describe("streamAiText", () => {
  it("sammelt den Text und meldet Zwischenstände", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, body: streamOf("Hal", "lo") })));
    const seen: string[] = [];
    const text = await streamAiText({ action: "improve", text: "x" }, (t) => seen.push(t));
    expect(text).toBe("Hallo");
    expect(seen).toEqual(["Hal", "Hallo"]);
  });
  it("wirft bei Fehler mitten im Stream, ohne ihn als Text zu zeigen", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, body: streamOf("Teil", "\u0000LIBREDOC_AI_ERROR:Der KI-Dienst ist nicht erreichbar.") })),
    );
    const seen: string[] = [];
    await expect(streamAiText({ action: "improve", text: "x" }, (t) => seen.push(t))).rejects.toThrow(
      "Der KI-Dienst ist nicht erreichbar.",
    );
    expect(seen).toEqual(["Teil"]);
  });
  it("gibt die Meldung des Servers bei HTTP-Fehlern weiter", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 403, body: null, json: async () => ({ message: "Forbidden" }) })),
    );
    await expect(streamAiText({ action: "improve", text: "x" }, () => {})).rejects.toThrow("Forbidden");
  });
});
