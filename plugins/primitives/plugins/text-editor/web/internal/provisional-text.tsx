import { useCallback, useEffect } from "react";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import {
  $getNodeByKey,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  HISTORY_MERGE_TAG,
  type LexicalEditor,
  type NodeKey,
} from "lexical";
import { getNodeExtensions } from "./node-extensions";
import { $insertMarkdownSnippet } from "./markdown";
import {
  $isProvisionalTextNode,
  ProvisionalTextNode,
} from "./provisional-text-node";

/** The one live provisional node of each editor, by key. */
const liveKeys = new WeakMap<LexicalEditor, NodeKey>();

function $liveNode(editor: LexicalEditor): ProvisionalTextNode | null {
  const key = liveKeys.get(editor);
  if (key === undefined) return null;
  const node = $getNodeByKey(key);
  return $isProvisionalTextNode(node) && node.isAttached() ? node : null;
}

/**
 * Show text that is not settled yet at the caret, then settle it — the
 * editor's half of dictation. `show(text)` draws (or redraws) the provisional
 * run, `show("")` removes it; `settle(text)` replaces it with real text through
 * the editor's one insert (`useInsertMarkdown`'s), as one undoable step.
 * Showing never touches the value, the undo history or the focus.
 *
 * Must be called inside a `LexicalComposer` (the editor's own subtree).
 */
export function useProvisionalText(): {
  show: (text: string) => void;
  settle: (text: string) => void;
} {
  const [editor] = useLexicalComposerContext();

  const show = useCallback(
    (text: string) => {
      editor.update(
        () => {
          const live = $liveNode(editor);
          if (text === "") {
            live?.remove();
            liveKeys.delete(editor);
            return;
          }
          if (live) {
            live.setText(text);
            return;
          }
          const node = new ProvisionalTextNode(text);
          const selection = $getSelection();
          if ($isRangeSelection(selection)) {
            selection.insertNodes([node]);
          } else {
            // No caret (the field was never focused): at the end, where an
            // insert would land — without making a caret, which would take
            // the focus.
            const last = $getRoot().getLastChild();
            if (!$isElementNode(last)) return;
            last.append(node);
          }
          liveKeys.set(editor, node.getKey());
        },
        { tag: HISTORY_MERGE_TAG },
      );
    },
    [editor],
  );

  const settle = useCallback(
    (text: string) => {
      editor.update(
        () => {
          const live = $liveNode(editor);
          liveKeys.delete(editor);
          if (live) {
            live.selectPrevious();
            live.remove();
          }
          $insertMarkdownSnippet(text, getNodeExtensions());
        },
        { onUpdate: () => editor.focus() },
      );
    },
    [editor],
  );

  return { show, settle };
}

/**
 * Keeps at most the live provisional node in the editor: any other one that
 * appears — an undo restoring a state taken while text was provisional, a
 * paste of copied provisional text — is removed at once, or it would stay
 * drawn with nothing left to settle or clear it.
 */
export function ProvisionalTextPlugin() {
  const [editor] = useLexicalComposerContext();
  useEffect(
    () =>
      editor.registerMutationListener(
        ProvisionalTextNode,
        (mutations) => {
          const stray = [...mutations]
            .filter(
              ([key, kind]) =>
                kind === "created" && key !== liveKeys.get(editor),
            )
            .map(([key]) => key);
          if (stray.length === 0) return;
          editor.update(
            () => {
              for (const key of stray) $getNodeByKey(key)?.remove();
            },
            { tag: HISTORY_MERGE_TAG },
          );
        },
        { skipInitialization: true },
      ),
    [editor],
  );
  return null;
}
