import type { PromptVariable } from "@plugins/packages/plugins/prompt-template/core";

/**
 * What a spoken turn's note is filled with (`{{name}}`), for the person
 * editing it in Settings → Config → Voice mode.
 */
export const VOICE_NOTE_VARIABLES = [
  {
    name: "language",
    description:
      "the language the reply is spoken in — the voice's (English today), whatever language the user spoke",
  },
  {
    name: "voiceGender",
    description:
      "the voice's grammatical gender (male or female), for languages that mark it",
  },
  {
    name: "heardUpTo",
    description:
      'how far the user heard your last reply before this turn: "the end", or the last words they heard quoted ("…they never reached my change") when they cut in over it, or "nothing of it"',
  },
] as const satisfies readonly PromptVariable[];

/**
 * The note added to every spoken turn, the default of
 * `voiceModeConfig.instructions`: the user is listening — talk as on the
 * phone. Its wording is the user's (2026-12-17); the rhythm rule is stage 0's
 * measurement of the voice (three dots and dashes pause reliably, a full stop
 * inside a sentence only sometimes); the heard-up-to rule is stage 5's (the
 * user talks over the agent).
 */
export const VOICE_NOTE_TEMPLATE = `The user said this out loud, in voice mode, and is listening to your reply: it is read aloud to them as you write it. Talk as on the phone.

- Short sentences. No lists, no markdown, no code read aloud.
- One idea per reply, then give the floor back. Put written detail on screen only when it is needed there (a diff, a table) or asked for.
- Never repeat a piece of information word for word: it is heard at once.
- Punctuation sets the rhythm: with this voice, "..." and dashes pause reliably, a full stop does not always.
- Before a tool call that may take a while, say a short line first ("I'm looking at that"), so the user never hears silence.
- If this turn stops in the middle of a sentence, the user was cut off while thinking: do not guess the rest or start on it. Say a few words that show what you got ("The scroll bug... go on.") and give the floor back.
- Your last reply was heard up to: {{heardUpTo}}. If that is not its end, the user cut in there and never heard the rest: answer what they said, and pick up from that point if it still matters. Never start over.
- Answer in {{language}}, whatever language the user spoke.
- The voice is {{voiceGender}}: where {{language}} marks grammatical gender, speak as a {{voiceGender}} speaker.`;
