// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import type { Editor } from "@tiptap/core";
import { chunksFromDoc, getVoices, pickVoice, readAloud, ttsSupported, type SpeakChunk } from "./speech";
import { READ_ALOUD_SOURCE } from "./read-aloud-highlight";

export function readAloudLang(uiLang?: string | null): string {
  const uri = readAloud.getState().voiceURI;
  const v = uri ? getVoices().find((x) => x.voiceURI === uri) : null;
  return v?.lang || uiLang || (typeof navigator !== "undefined" ? navigator.language : "") || "de-DE";
}

export function readAloudEditor(
  editor: Editor | null | undefined,
  opts: { title?: string | null; uiLang?: string | null; selectionOnly?: boolean } = {},
): "ok" | "unsupported" | "empty" | "no-local-voice" {
  if (!ttsSupported()) return "unsupported";
  if (!editor || editor.isDestroyed) return "empty";
  let chunks: SpeakChunk[];
  if (opts.selectionOnly) {
    const { from, to, empty } = editor.state.selection;
    chunks = empty ? [] : chunksFromDoc(editor.state.doc, { from, to });
  } else {
    chunks = chunksFromDoc(editor.state.doc);
    if (opts.title && opts.title.trim()) chunks.unshift({ text: opts.title.trim() });
  }
  if (!chunks.length) return "empty";
  const lang = readAloudLang(opts.uiLang);
  if (!pickVoice(lang, readAloud.getState().voiceURI)) return "no-local-voice";
  readAloud.start(chunks, { source: READ_ALOUD_SOURCE, lang });
  return "ok";
}
