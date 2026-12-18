/**
 * The `<voice-mode>` token: a spoken turn's note to the agent — that the user
 * is listening, and how to talk — appended after the words the user said,
 * like Ask equin's `<page-context>` — on the same line, so the user's bubble
 * draws it as a small "Spoken" chip right after their words (`InlineChip.Tag`, `sentOnly`: a stopped turn handed back to
 * the draft drops it). Typed turns carry none.
 *
 * ```
 * Why did the build fail? <voice-mode language="en">
 * …the note: voiceModeConfig.instructions, filled for this turn…
 * </voice-mode>
 * ```
 */
export const VOICE_MODE_TAG = "voice-mode";

/** One `<voice-mode …>…</voice-mode>` token. */
export const VOICE_MODE_RE =
  /<voice-mode(?:\s+[\w-]+="[^"]*")*\s*>[\s\S]*?<\/voice-mode>/g;

const OPEN_RE = /^<voice-mode((?:\s+[\w-]+="[^"]*")*)\s*>/;
const ATTR_RE = /([\w-]+)="([^"]*)"/g;

/** The words the user said, then the note on their line, as the turn's text. */
export function formatSpokenTurn(
  words: string,
  note: { text: string; language: string },
): string {
  // A closing tag inside the note (an edited template quoting one) would end
  // the token early.
  const body = note.text
    .trim()
    .replaceAll(`</${VOICE_MODE_TAG}`, `<\\/${VOICE_MODE_TAG}`);
  const language = note.language.replace(/[^\w-]/g, "");
  return `${words.trim()} <${VOICE_MODE_TAG} language="${language}">\n${body}\n</${VOICE_MODE_TAG}>`;
}

/** The language a token names (`null` without one). */
export function spokenTurnLanguage(token: string): string | null {
  const open = OPEN_RE.exec(token);
  if (!open) return null;
  for (const [, k, v] of open[1]!.matchAll(ATTR_RE))
    if (k === "language" && v) return v;
  return null;
}

/** `text` without its voice-mode tokens: the words the user said. */
export function stripSpokenTurn(text: string): string {
  return text.replace(VOICE_MODE_RE, "").trimEnd();
}
