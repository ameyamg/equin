/** What the mic needs from the editor it dictates into: where words go. */
export interface VoiceInputProps {
  /** Insert settled text at the caret (or the end when there is none). */
  insertText: (text: string) => void;
}
