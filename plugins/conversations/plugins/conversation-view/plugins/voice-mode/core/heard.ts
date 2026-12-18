/**
 * How far a reply was heard when the user cut in — what the transcript marks
 * ("heard to here") and what the next spoken turn tells the agent, so it
 * continues from there instead of starting over.
 */

/** Speaking rate used while a sentence's length is not known yet (ms per character). */
const MS_PER_CHAR = 65;

/**
 * The words of the playing sentence heard so far, by the share of it played:
 * `playedMs` and `durationMs` are both heard time at the sentence's `pace`.
 * While its length is not known yet, it is estimated from its text, at that
 * pace.
 */
export function spokenPart(now: {
  text: string;
  playedMs: number;
  durationMs: number | null;
  pace: number;
}): string {
  const total = now.durationMs ?? (now.text.length * MS_PER_CHAR) / now.pace;
  const share = total > 0 ? Math.min(1, now.playedMs / total) : 0;
  const words = now.text.split(/\s+/).filter(Boolean);
  return words.slice(0, Math.round(words.length * share)).join(" ");
}

/** How many of the last heard words the agent is quoted. */
export const HEARD_QUOTE_WORDS = 12;

/**
 * The `{{heardUpTo}}` of the note: the last words heard of the reply that was
 * cut, quoted (`"…they never reached my change"`); `nothing of it` when the
 * user cut in before its first word; `the end` when nothing was cut.
 */
export function heardUpTo(cut: { heard: string } | null): string {
  if (cut === null) return "the end";
  const words = cut.heard.split(/\s+/).filter(Boolean);
  if (words.length === 0) return "nothing of it";
  const tail = words.slice(-HEARD_QUOTE_WORDS).join(" ");
  return `"${words.length > HEARD_QUOTE_WORDS ? "…" : ""}${tail}"`;
}
