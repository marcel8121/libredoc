import {
  InputRule,
  Node,
  defaultBlockAt,
  mergeAttributes,
} from "@tiptap/core";
import { Selection } from "@tiptap/pm/state";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    detailsSummary: {
      setDetailsSummaryLevel: (level: number | null) => ReturnType;
    };
  }
}

export interface DetailsSummaryOptions {
  HTMLAttributes: Record<string, any>;
  levels: number[];
}

const childHeading = (element: HTMLElement) =>
  element.querySelector<HTMLElement>(
    ":scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > h5, :scope > h6",
  );

export const DetailsSummary = Node.create<DetailsSummaryOptions>({
  name: "detailsSummary",
  group: "block",
  content: "inline*",
  defining: true,
  isolating: true,
  selectable: false,
  addOptions() {
    return {
      HTMLAttributes: {},
      levels: [1, 2, 3, 4, 5, 6],
    };
  },
  addAttributes() {
    return {
      // taken over from the heading, so that links to it keep working
      id: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-id"),
        renderHTML: ({ id }) => (id ? { "data-id": id } : {}),
      },
      level: {
        default: null,
        parseHTML: (element) => {
          const level = Number(
            element.getAttribute("data-level") ??
              childHeading(element)?.tagName.slice(1),
          );
          return this.options.levels.includes(level) ? level : null;
        },
        renderHTML: ({ level }) =>
          level
            ? { "data-level": level, role: "heading", "aria-level": level }
            : {},
      },
    };
  },
  parseHTML() {
    return [
      {
        tag: "summary",
        contentElement: (element: HTMLElement) =>
          childHeading(element) ?? element,
      },
    ];
  },
  renderHTML({ HTMLAttributes }) {
    return [
      "summary",
      mergeAttributes(
        { "data-type": this.name },
        this.options.HTMLAttributes,
        HTMLAttributes,
      ),
      0,
    ];
  },
  addCommands() {
    return {
      setDetailsSummaryLevel:
        (level) =>
        ({ tr, dispatch }) => {
          const { $from, $to } = tr.selection;
          if ($from.parent.type.name !== this.name || !$from.sameParent($to)) {
            return false;
          }
          if (level !== null && !this.options.levels.includes(level)) {
            return false;
          }
          if (dispatch) tr.setNodeAttribute($from.before(), "level", level);
          return true;
        },
    };
  },
  addInputRules() {
    return [
      new InputRule({
        find: /^(#{1,6})\s$/,
        handler: ({ state, range, match }) => {
          const $from = state.doc.resolve(range.from);
          const level = match[1].length;
          if (
            $from.parent.type !== this.type ||
            !this.options.levels.includes(level)
          ) {
            return null;
          }
          state.tr
            .delete(range.from, range.to)
            .setNodeAttribute($from.before(), "level", level);
        },
      }),
    ];
  },
  addKeyboardShortcuts() {
    // like the heading shortcuts, which cannot work inside a toggle title
    const toggleLevel = (level: number) => () => {
      const { parent } = this.editor.state.selection.$from;
      return this.editor.commands.setDetailsSummaryLevel(
        parent.attrs.level === level ? null : level,
      );
    };

    return {
      ...Object.fromEntries(
        this.options.levels.map((level) => [
          `Mod-Alt-${level}`,
          toggleLevel(level),
        ]),
      ),
      "Mod-Alt-0": () => this.editor.commands.setDetailsSummaryLevel(null),
      Backspace: ({ editor }) => {
        const state = editor.state;
        const selection = state.selection;
        if (selection.$anchor.parent.type.name !== this.name) {
          return false;
        }
        if (!selection.empty || selection.$anchor.parentOffset !== 0) {
          return false;
        }
        if (selection.$anchor.parent.attrs.level) {
          return editor.commands.setDetailsSummaryLevel(null);
        }
        return editor.chain().unsetDetails().focus().run();
      },
      Enter: ({ editor }) => {
        const view = editor.view;
        const state = editor.state;

        const head = state.selection.$head;
        if (head.parent.type.name !== this.name) {
          return false;
        }

        const hasOffset =
          // @ts-ignore
          view.domAtPos(head.after() + 1).node.offsetParent !== null;
        const findNode = hasOffset
          ? state.doc.nodeAt(head.after())
          : head.node(-2);
        if (!findNode) {
          return false;
        }

        const indexAfter = hasOffset ? 0 : head.indexAfter(-1);
        const nodeType = defaultBlockAt(findNode.contentMatchAt(indexAfter));
        if (
          !nodeType ||
          !findNode.canReplaceWith(indexAfter, indexAfter, nodeType)
        ) {
          return false;
        }

        const defaultNode = nodeType.createAndFill();
        if (!defaultNode) {
          return false;
        }

        const tr = state.tr;
        const after = hasOffset ? head.after() + 1 : head.after(-1);
        tr.replaceWith(after, after, defaultNode);
        tr.setSelection(Selection.near(tr.doc.resolve(after), 1));

        tr.scrollIntoView();
        view.dispatch(tr);

        return true;
      },
    };
  },
});
