import { useEffect } from "react";
import { useProvisionalText } from "@plugins/primitives/plugins/text-editor/web";
import { VoiceInputButton } from "./voice-input-button";

/**
 * The mic for any `TextEditor`'s own subtree (its `bottomSlot`, the prompt
 * editor's floating actions): the words heard but not settled yet are drawn
 * in the field at the caret, and settle there — so a composer draws it with
 * no wiring, the way it draws the "+" (AttachFilesButton).
 */
export function DictationButton() {
  const { show, settle } = useProvisionalText();
  // A mic that goes (an engine switch, the composer closing) takes the words
  // it was still drawing with it.
  useEffect(() => () => show(""), [show]);
  return <VoiceInputButton show={show} settle={settle} />;
}
