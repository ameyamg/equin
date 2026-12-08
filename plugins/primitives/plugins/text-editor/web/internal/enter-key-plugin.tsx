import { useEffect } from "react";
import {
  COMMAND_PRIORITY_HIGH,
  createCommand,
  KEY_ENTER_COMMAND,
  type LexicalCommand,
} from "lexical";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";

/**
 * An Enter pressed in a field embedded in the editor (a decorator's own
 * textarea, which keeps its keystrokes from Lexical) offered to the editor's
 * submit rule below, so Enter does in it what it does in the editor's text.
 * Returns true when the rule took the key (it submitted, or left a ⌘↵ to the
 * page); false means the key is the field's own (a newline).
 */
export const SUBMIT_KEY_COMMAND: LexicalCommand<KeyboardEvent> =
  createCommand("SUBMIT_KEY_COMMAND");

/**
 * ⌘/Ctrl+Enter is never a newline. With an `onSubmit` it submits, in every
 * submit mode, so the same muscle memory works in every composer; `"enter"`
 * additionally submits on a bare Enter (Shift / Alt+Enter still insert a
 * newline there). Without one (`onSubmit` absent, or `submitMode: "none"`)
 * the key is left to the page: the editor does not take it, so a surface
 * shortcut on ⌘↵ (a Submit bar sending what the field drafts) fires from
 * inside the field instead of a line being inserted. `"bare-enter"`: a bare
 * Enter submits and ⌘/Ctrl+Enter is left to the page as above — a field
 * whose Enter moves on (a decision's note) inside a surface whose ⌘↵ sends.
 */
export function EnterKeyPlugin({
  onSubmit,
  submitMode,
}: {
  onSubmit: (() => void) | null;
  submitMode: "enter" | "bare-enter" | "cmd-enter" | "none";
}) {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    const submitRule = (event: KeyboardEvent | null): boolean => {
        if (!event) return false;
        if (event.isComposing) return false;
        const modSubmit = event.metaKey || event.ctrlKey;
        if (
          onSubmit === null ||
          submitMode === "none" ||
          (submitMode === "bare-enter" && modSubmit)
        )
          // Handled (no paragraph) but not prevented: it reaches the page.
          return modSubmit;
        const bareSubmit =
          (submitMode === "enter" || submitMode === "bare-enter") &&
          !event.shiftKey &&
          !event.altKey;
        if (!modSubmit && !bareSubmit) return false;
        event.preventDefault();
        onSubmit();
        return true;
    };
    const unregisterEnter = editor.registerCommand(
      KEY_ENTER_COMMAND,
      submitRule,
      COMMAND_PRIORITY_HIGH,
    );
    const unregisterEmbedded = editor.registerCommand(
      SUBMIT_KEY_COMMAND,
      submitRule,
      COMMAND_PRIORITY_HIGH,
    );
    return () => {
      unregisterEnter();
      unregisterEmbedded();
    };
  }, [editor, onSubmit, submitMode]);

  return null;
}
