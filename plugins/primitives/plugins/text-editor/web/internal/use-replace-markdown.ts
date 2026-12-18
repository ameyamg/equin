import { useCallback } from "react";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { getNodeExtensions } from "./node-extensions";
import { $replaceWithMarkdown } from "./markdown";

/**
 * Replace the whole draft with a raw markdown text and put the caret at its
 * end, focused — for text handed back to the user to rewrite (a rewound
 * message). Goes through the editor like a keystroke, so `onChange` (and a
 * kept draft) see it as the editor's own edit, and it is one undoable step.
 *
 * Must be called inside a `LexicalComposer` (the editor's own subtree).
 */
export function useReplaceMarkdown(): (text: string) => void {
  const [editor] = useLexicalComposerContext();
  return useCallback(
    (text: string) => {
      editor.update(
        () => {
          // Read at call time, not at render: the registry folds in lazy
          // sources (see `useInsertMarkdown`).
          $replaceWithMarkdown(text, getNodeExtensions());
        },
        { onUpdate: () => editor.focus() },
      );
    },
    [editor],
  );
}
