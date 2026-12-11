import { useInsertMarkdown } from "@plugins/primitives/plugins/text-editor/web";
import { VoiceInputButton } from "./voice-input-button";

/**
 * The mic for any `TextEditor`'s own subtree (its `bottomSlot`): it dictates
 * through the editor's one insert path, so a composer draws it with no wiring —
 * the way it draws the "+" (AttachFilesButton).
 */
export function DictationButton() {
  const insertText = useInsertMarkdown();
  return <VoiceInputButton insertText={insertText} />;
}
