import type { SpeechVoice } from "@plugins/media/plugins/speech/core";
import { renderPrompt } from "@plugins/packages/plugins/prompt-template/core";
import { formatSpokenTurn, heardUpTo } from "../../core";

const LANGUAGE_NAMES = new Intl.DisplayNames(["en"], { type: "language" });

/**
 * A spoken turn as it is sent: the words, then the `<voice-mode>` note — the
 * Voice mode instructions (`template`) filled for the voice that will answer
 * and for how far the reply cut in on was heard (`cut`, null: none).
 */
export function renderSpokenTurn(
  words: string,
  {
    template,
    voice,
    cut,
  }: { template: string; voice: SpeechVoice; cut: { heard: string } | null },
): string {
  const note = renderPrompt(template, {
    language: LANGUAGE_NAMES.of(voice.language) ?? voice.language,
    voiceGender: voice.gender,
    heardUpTo: heardUpTo(cut),
  });
  if (!note.ok)
    throw new Error(
      `Voice mode's instructions name unknown variables: ${note.unknown.join(", ")}`,
    );
  return formatSpokenTurn(words, { text: note.text, language: voice.language });
}
