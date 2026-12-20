// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Editor } from "@tiptap/core";
import { readAloud } from "./speech";

export const READ_ALOUD_SOURCE = "editor";

const key = new PluginKey<DecorationSet>("libredocReadAloudHighlight");

function build(doc: any): DecorationSet {
  const s = readAloud.getState();
  if (s.status === "idle" || s.source !== READ_ALOUD_SOURCE || !s.range) return DecorationSet.empty;
  const size = doc.content.size;
  const clamp = (n: number) => Math.min(Math.max(n, 0), size);
  const decos: Decoration[] = [];
  const from = clamp(s.range.from);
  const to = clamp(s.range.to);
  if (to > from) decos.push(Decoration.inline(from, to, { class: "libredoc-tts-sentence" }));
  if (s.word) {
    const wf = clamp(s.word.from);
    const wt = clamp(s.word.to);
    if (wt > wf) decos.push(Decoration.inline(wf, wt, { class: "libredoc-tts-word" }));
  }
  try {
    return DecorationSet.create(doc, decos);
  } catch {
    return DecorationSet.empty;
  }
}

export function attachReadAloudHighlight(editor: Editor): () => void {
  if (!editor || editor.isDestroyed) return () => undefined;
  const plugin = new Plugin<DecorationSet>({
    key,
    state: {
      init: (_c, state) => build(state.doc),
      apply: (tr, old) => (tr.getMeta(key) || tr.docChanged ? build(tr.doc) : old),
    },
    props: {
      decorations: (state) => key.getState(state),
    },
  });
  try {
    editor.registerPlugin(plugin);
  } catch {
    return () => undefined;
  }

  let lastFrom: number | null = null;
  const unsubscribe = readAloud.subscribe(() => {
    if (editor.isDestroyed) return;
    try {
      editor.view.dispatch(editor.state.tr.setMeta(key, true).setMeta("addToHistory", false));
    } catch {
      return;
    }
    const s = readAloud.getState();
    const from = s.source === READ_ALOUD_SOURCE && s.range ? s.range.from : null;
    if (from !== null && from !== lastFrom) {
      lastFrom = from;
      scrollToPos(editor, from);
    }
    if (from === null) lastFrom = null;
  });

  return () => {
    unsubscribe();
    if (!editor.isDestroyed) {
      try {
        editor.unregisterPlugin(key);
      } catch {
      }
    }
  };
}

function scrollToPos(editor: Editor, pos: number) {
  try {
    const coords = editor.view.coordsAtPos(Math.min(pos, editor.state.doc.content.size));
    const margin = 120;
    if (coords.top < margin || coords.bottom > window.innerHeight - margin) {
      const { node } = editor.view.domAtPos(pos);
      const el = (node.nodeType === 1 ? node : node.parentElement) as HTMLElement | null;
      el?.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  } catch {
  }
}
