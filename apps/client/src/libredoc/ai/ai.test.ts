import { afterEach, describe, expect, it, vi } from "vitest";
import { dropActiveContent, stripUnsafeMarkdown } from "./components/editor/ai-menu/ai-menu";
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

describe("AI answers are sanitised", () => {
  it("removes images and raw HTML", () => {
    expect(stripUnsafeMarkdown("Hallo ![Logo](https://evil.example/p.png?d=geheim) Welt")).toBe("Hallo Logo Welt");
    expect(stripUnsafeMarkdown('a <img src="https://x"> b <script>x</script>')).toBe("a  b x");
    expect(stripUnsafeMarkdown("[Link](https://a.example) **fett**")).toBe("[Link](https://a.example) **fett**");
  });
  it("leaves code untouched", () => {
    const block = "```html\n<div class=\"x\">Hi</div>\n```";
    expect(stripUnsafeMarkdown(`Use \`<br>\`:\n\n${block}\n\n<b>end</b>`)).toBe(`Use \`<br>\`:\n\n${block}\n\nend`);
    expect(stripUnsafeMarkdown("```\n<a>\n```\n![x](https://evil.example/p.png)")).toBe("```\n<a>\n```\nx");
  });
  it("does not take escaped or broken backticks for code", () => {
    expect(stripUnsafeMarkdown("\\`![x](https://evil.example/p)\\`")).not.toContain("evil.example");
    expect(stripUnsafeMarkdown("`a\n\n![x](https://evil.example/p) b`")).not.toContain("evil.example");
  });
  it("drops everything that loads something from the finished HTML", () => {
    expect(dropActiveContent('<p>a<img src="https://x"><iframe src="https://y"></iframe><code>&lt;img&gt;</code></p>')).toBe("<p>a<code>&lt;img&gt;</code></p>");
    expect(dropActiveContent('<div data-type="embed" data-src="https://x"></div><p>b</p>')).toBe("<p>b</p>");
  });
});

describe("streamAiText", () => {
  it("collects the text and reports progress", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, body: streamOf("Hal", "lo") })));
    const seen: string[] = [];
    const text = await streamAiText({ action: "improve", text: "x" }, (t) => seen.push(t));
    expect(text).toBe("Hallo");
    expect(seen).toEqual(["Hal", "Hallo"]);
  });
  it("throws on an error mid-stream without showing it as text", async () => {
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
  it("passes on the server message for HTTP errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 403, body: null, json: async () => ({ message: "Forbidden" }) })),
    );
    await expect(streamAiText({ action: "improve", text: "x" }, () => {})).rejects.toThrow("Forbidden");
  });
});
