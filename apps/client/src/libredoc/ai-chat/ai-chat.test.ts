import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api-client", () => ({ default: {} }));
vi.mock("@docmost/editor-ext", async () => {
  const { marked } = await import("marked");
  return { markdownToHtml: (s: string) => marked.parse(s, { async: false }) };
});

import { linkCitations, renderAnswerHtml } from "./utils/render-answer";
import { parseStreamLines } from "./services/ai-chat-service";
import { groupChatsByAge } from "./utils/group-chats-by-age";
import type { ChatSource } from "./types/ai-chat.types";

const sources: ChatSource[] = [
  { id: "1", slugId: "abc123", title: "Reisekosten", spaceSlug: "hr", icon: null },
  { id: "2", slugId: "def456", title: "Urlaub", spaceSlug: "hr", icon: null },
];

describe("Antwort des Chats wird sicher dargestellt", () => {
  it("entfernt Bilder (Daten könnten über die Bildadresse abfließen)", () => {
    const html = renderAnswerHtml("Hallo ![x](https://evil.example/p.png?d=geheim) <img src='https://evil.example/a.png'> Welt");
    expect(html).not.toMatch(/<img/i);
    expect(html).not.toContain("evil.example");
  });

  it("entfernt Links nach außen, behält den Text", () => {
    const html = renderAnswerHtml("[Klick](https://evil.example/?d=1) und [auch](//evil.example) und [js](javascript:alert(1))");
    expect(html).not.toContain("evil.example");
    expect(html).not.toContain("javascript:");
    expect(html).toContain("Klick");
    expect(html).not.toMatch(/href=/);
  });

  it("behält Links auf Seiten dieses Wikis", () => {
    const html = renderAnswerHtml("[Seite](/s/hr/p/abc123)");
    expect(html).toContain('href="/s/hr/p/abc123"');
  });

  it("entfernt Skripte, Formulare und Stilangaben", () => {
    const html = renderAnswerHtml('<script>alert(1)</script><form action="https://evil.example"><input name=x></form><p style="x">a</p><iframe src="https://evil.example"></iframe>');
    expect(html).not.toMatch(/<script|<form|<input|<iframe|style=/i);
    expect(html).not.toContain("evil.example");
  });

  it("macht aus [1] einen Link auf die Quelle, aber nur für vorhandene Quellen und nicht in Code", () => {
    expect(linkCitations("Siehe [1] und [2], nicht [3].", sources)).toBe(
      "Siehe [\\[1\\]](/s/hr/p/abc123) und [\\[2\\]](/s/hr/p/def456), nicht [3].",
    );
    expect(linkCitations("`a[1]` und ```\nb[1]\n```", sources)).toBe("`a[1]` und ```\nb[1]\n```");
    expect(linkCitations("[1](https://x.example)", sources)).toBe("[1](https://x.example)");
    expect(linkCitations("Text [1]", [])).toBe("Text [1]");
    const html = renderAnswerHtml("Das gilt [1].", sources);
    expect(html).toContain('href="/s/hr/p/abc123"');
  });

  it("kodiert Bereichs- und Seitenkennung in der Adresse", () => {
    const evil: ChatSource = { id: "x", slugId: "a/b?c", title: "t", spaceSlug: "s p", icon: null };
    expect(linkCitations("[1]", [evil])).toContain("/s/s%20p/p/a%2Fb%3Fc");
  });
});

describe("parseStreamLines", () => {
  it("zerlegt Ereignisse, hält unvollständige Zeilen zurück und erkennt das Ende", () => {
    const a = parseStreamLines('data: {"type":"content","text":"Hal"}\n\ndata: {"type":"content","te');
    expect(a.events).toEqual([{ type: "content", text: "Hal" }]);
    expect(a.rest).toBe('data: {"type":"content","te');
    const b = parseStreamLines(a.rest + 'xt":"lo"}\n\ndata: [DONE]\n\n');
    expect(b.events).toEqual([{ type: "content", text: "lo" }, "done"]);
  });
  it("ignoriert kaputte und fremde Zeilen", () => {
    expect(parseStreamLines('data: {kaputt\n: Kommentar\ndata: {"kein":"typ"}\ndata: {"type":"done","messageId":"m"}\n').events).toEqual([
      { type: "done", messageId: "m" },
    ]);
  });
});

describe("groupChatsByAge", () => {
  const chat = (id: string, updatedAt: string) => ({ id, workspaceId: "w", creatorId: "u", title: id, createdAt: updatedAt, updatedAt });
  it("sortiert in Heute, Gestern und ältere Gruppen und lässt leere weg", () => {
    const now = new Date(2026, 11, 16, 12, 0, 0);
    const day = 24 * 3600 * 1000;
    const groups = groupChatsByAge(
      [
        chat("a", new Date(2026, 11, 16, 9).toISOString()),
        chat("b", new Date(now.getTime() - day).toISOString()),
        chat("c", new Date(now.getTime() - 3 * day).toISOString()),
        chat("d", new Date(now.getTime() - 100 * day).toISOString()),
      ],
      (k) => k,
      now,
    );
    expect(groups.map((g) => [g.key, g.chats.map((c) => c.id)])).toEqual([
      ["today", ["a"]],
      ["yesterday", ["b"]],
      ["week", ["c"]],
      ["older", ["d"]],
    ]);
  });
});
