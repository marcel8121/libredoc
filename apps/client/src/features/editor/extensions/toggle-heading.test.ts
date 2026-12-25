import { Editor, type JSONContent } from "@tiptap/core";
import { StarterKit } from "@tiptap/starter-kit";
import {
  Details,
  DetailsContent,
  DetailsSummary,
  Heading,
  UniqueID,
  htmlToMarkdown,
  markdownToHtml,
} from "@docmost/editor-ext";
import { afterEach, describe, expect, it } from "vitest";
import { recalculateLinks } from "@/features/editor/components/table-of-contents/table-of-contents.utils";

const extensions = [
  StarterKit.configure({ heading: false }),
  Heading,
  Details,
  DetailsSummary,
  DetailsContent,
];

let editor: Editor;

const create = (content: JSONContent | string) =>
  (editor = new Editor({ extensions, content }));

const toggle = (level: number | null, title = "Title"): JSONContent => ({
  type: "doc",
  content: [
    {
      type: "details",
      content: [
        {
          type: "detailsSummary",
          attrs: { level },
          content: title ? [{ type: "text", text: title }] : [],
        },
        { type: "detailsContent", content: [{ type: "paragraph" }] },
      ],
    },
  ],
});

const first = () => editor.state.doc.firstChild;
const level = () => first().firstChild.attrs.level;

function type(text: string) {
  for (const char of text) {
    const { from, to } = editor.state.selection;
    const insert = () => editor.state.tr.insertText(char, from, to);
    const handled = editor.view.someProp("handleTextInput", (handle) =>
      handle(editor.view, from, to, char, insert),
    );
    if (!handled) editor.view.dispatch(insert());
  }
}

const press = (key: string, init: KeyboardEventInit = {}) =>
  editor.view.someProp("handleKeyDown", (handle) =>
    handle(editor.view, new KeyboardEvent("keydown", { key, ...init })),
  );

afterEach(() => editor?.destroy());

describe("toggle headings", () => {
  it("turns a title into a heading and changes the level", () => {
    create(toggle(null));
    editor.commands.setTextSelection(2);

    type("## ");
    expect(level()).toBe(2);
    expect(first().firstChild.textContent).toBe("Title");

    type("### ");
    expect(level()).toBe(3);

    editor.commands.undo();
    expect(level()).not.toBe(3);
  });

  it("resets the level on Backspace before unwrapping", () => {
    create(toggle(2));
    editor.commands.setTextSelection(2);

    press("Backspace");
    expect(first().type.name).toBe("details");
    expect(level()).toBeNull();

    press("Backspace");
    expect(first().type.name).toBe("paragraph");
  });

  it("unwraps into a heading of the same level", () => {
    create(toggle(3));
    editor.commands.setTextSelection(3);

    editor.commands.unsetDetails();

    expect(first().type.name).toBe("heading");
    expect(first().attrs.level).toBe(3);
    expect(first().textContent).toBe("Title");
  });

  it("keeps a heading as the title when toggled", () => {
    create("<h2>Chapter</h2>");
    editor.commands.setTextSelection(3);

    editor.commands.setDetails();

    expect(first().type.name).toBe("details");
    expect(level()).toBe(2);
    expect(first().firstChild.textContent).toBe("Chapter");
    expect(editor.state.selection.$from.parent.type.name).toBe(
      "detailsSummary",
    );
  });

  it("keeps the id of a heading, so that links to it still work", () => {
    editor = new Editor({
      extensions: [...extensions, UniqueID.configure({ types: ["heading"] })],
      content: {
        type: "doc",
        content: [{ type: "heading", attrs: { level: 2, id: "abc" }, content: [{ type: "text", text: "Chapter" }] }],
      },
    });
    editor.commands.setTextSelection(3);
    const id = "abc";

    editor.commands.setDetails();
    expect(first().firstChild.attrs.id).toBe(id);
    expect(editor.getHTML()).toContain(`data-id="${id}"`);

    editor.commands.unsetDetails();
    expect(first().attrs.id).toBe(id);
  });

  it("round-trips through HTML with heading semantics", () => {
    const html = create(toggle(2)).getHTML();
    expect(html).toContain('data-level="2"');
    expect(html).toContain('role="heading"');
    expect(html).toContain('aria-level="2"');
    editor.destroy();

    create(html);
    expect(level()).toBe(2);
  });

  it("round-trips through Markdown", async () => {
    const markdown = htmlToMarkdown(create(toggle(2)).getHTML());
    expect(markdown).toContain("<summary><h2>Title</h2></summary>");
    editor.destroy();

    create(await markdownToHtml(markdown));
    expect(first().type.name).toBe("details");
    expect(level()).toBe(2);
    expect(first().firstChild.textContent).toBe("Title");
  });

  it("opens old content without a level unchanged", () => {
    create(
      '<details><summary data-type="detailsSummary">Old</summary><div data-type="detailsContent"><p>Body</p></div></details>',
    );

    expect(level()).toBeNull();
    expect(editor.getHTML()).not.toContain("role=");
    expect(editor.getHTML()).not.toContain("data-level");
  });

  it("lists toggle headings in the table of contents", () => {
    create(toggle(2));

    expect(recalculateLinks(editor).links).toMatchObject([
      { label: "Title", level: 2 },
    ]);
  });

  it("changes the level with the heading shortcut", () => {
    create(toggle(null));
    editor.commands.setTextSelection(2);

    press("1", { ctrlKey: true, altKey: true });

    expect(first().type.name).toBe("details");
    expect(level()).toBe(1);
  });
});
