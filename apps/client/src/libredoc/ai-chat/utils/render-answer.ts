// LibreDoc (AGPL-3.0).
import DOMPurify from "dompurify";
import { markdownToHtml } from "@docmost/editor-ext";
import type { ChatSource } from "../types/ai-chat.types";

const PAGE_LINK = /^\/s\/[^/?#\s]+\/p\/[^/?#\s]+$/;

const sanitizer = DOMPurify();
sanitizer.addHook("afterSanitizeAttributes", (node) => {
  if (node.tagName !== "A") return;
  const href = node.getAttribute("href") ?? "";
  if (!PAGE_LINK.test(href)) {
    node.removeAttribute("href");
    node.removeAttribute("target");
    node.removeAttribute("rel");
  }
});

export function linkCitations(markdown: string, sources: ChatSource[] = []): string {
  if (sources.length === 0) return markdown;
  return markdown
    .split(/(```[\s\S]*?```|`[^`\n]*`)/g)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part.replace(/\[(\d{1,2})\](?!\()/g, (whole, n: string) => {
            const source = sources[Number(n) - 1];
            return source ? `[\\[${n}\\]](${sourcePath(source)})` : whole;
          }),
    )
    .join("");
}

export function sourcePath(source: ChatSource): string {
  return `/s/${encodeURIComponent(source.spaceSlug)}/p/${encodeURIComponent(source.slugId)}`;
}

export function renderAnswerHtml(markdown: string, sources: ChatSource[] = []): string {
  const html = markdownToHtml(linkCitations(markdown, sources)) as string;
  return sanitizer.sanitize(html, {
    FORBID_TAGS: ["img", "picture", "source", "video", "audio", "iframe", "object", "embed", "form", "input", "style", "svg", "math"],
    FORBID_ATTR: ["style", "srcset", "src", "target"],
    ALLOWED_URI_REGEXP: /^\/s\/[^/?#\s]+\/p\/[^/?#\s]+$/,
  });
}
