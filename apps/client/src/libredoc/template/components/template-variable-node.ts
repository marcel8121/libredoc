// LibreDoc (AGPL-3.0).
import { Node } from "@tiptap/core";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    templateVariable: {
      insertTemplateVariable: () => ReturnType;
    };
  }
}

export const EditableTemplateVariable = Node.create({
  name: "templateVariable",
  group: "inline",
  inline: true,
  atom: true,
  addCommands() {
    return {
      insertTemplateVariable: () => () => false,
    };
  },
});
