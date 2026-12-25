import type { Editor } from "@tiptap/core";

type Level = 1 | 2 | 3;

// the title of the toggle the cursor is in, if any
export function toggleTitle(editor: Editor) {
  const { parent } = editor.state.selection.$from;
  return parent.type.name === "detailsSummary" ? parent : null;
}

export function isHeadingLevel(editor: Editor, level: Level) {
  const title = toggleTitle(editor);
  return title
    ? title.attrs.level === level
    : editor.isActive("heading", { level });
}

export function canToggleHeading(editor: Editor, level: Level) {
  return toggleTitle(editor)
    ? editor.can().setDetailsSummaryLevel(level)
    : editor.can().toggleHeading({ level });
}

export function toggleHeading(editor: Editor, level: Level) {
  const title = toggleTitle(editor);
  const chain = editor.chain().focus();
  if (title) {
    chain
      .setDetailsSummaryLevel(title.attrs.level === level ? null : level)
      .run();
  } else {
    chain.toggleHeading({ level }).run();
  }
}

export function canSetText(editor: Editor) {
  return toggleTitle(editor)
    ? editor.can().setDetailsSummaryLevel(null)
    : editor.can().toggleNode("paragraph", "paragraph");
}

export function setText(editor: Editor) {
  const chain = editor.chain().focus();
  if (toggleTitle(editor)) {
    chain.setDetailsSummaryLevel(null).run();
  } else {
    chain.toggleNode("paragraph", "paragraph").run();
  }
}
