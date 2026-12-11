/** What the mic needs from the editor it dictates into (`useProvisionalText`). */
export interface VoiceInputProps {
  /** Draw the words heard but not settled yet in the field; `""` clears them. */
  show: (text: string) => void;
  /** Settle words into the field, where the unsettled ones were drawn. */
  settle: (text: string) => void;
}
