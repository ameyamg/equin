// The note a turn carries when it withdrew the agent's open AskUserQuestion.
//
// An interrupting deny makes Claude Code write its fixed "The user doesn't
// want to proceed … STOP … wait for the user" text (the deny's own message is
// dropped), so an agent read a supervisor's `message_agent` sent over its
// question as the user refusing, and stopped (att-1796408328-umy8nf,
// 2026-12-04). The runtime appends this note to the turn that withdrew it, so
// the turn itself says what happened. No flaw of ours: the CLI's wording is not
// configurable.
//
// The note is written for the agent, not as part of the message: the
// transcript parser splits it off (`splitQuestionWithdrawn`) before it looks at
// the turn, so an event turn still draws as its event card and a typed message
// as what the person typed, and draws the note after it as its own harness row.
// One definition, so the writer and the reader cannot drift.

const TAG = "question-withdrawn";
const SEPARATOR = "\n\n";
const NOTE = `<${TAG}>Your AskUserQuestion was withdrawn because the message above came in its place (it may answer it). The "user doesn't want to proceed … STOP" text before it is Claude Code's fixed wording for a withdrawn question, not a refusal: act on the message above.</${TAG}>`;
const NOTE_RE = new RegExp(`\\s*<${TAG}>([\\s\\S]*?)</${TAG}>\\s*$`);

/** `text` with the question-withdrawn note appended. */
export function withQuestionWithdrawnNote(text: string): string {
  return `${text}${SEPARATOR}${NOTE}`;
}

/**
 * `text` without a trailing question-withdrawn note, and the note's own words
 * (null when it had none). Matched by its tag, not its wording, so a note
 * written before a rewording is split off too; a tag anywhere but at the end is
 * the user's own text.
 */
export function splitQuestionWithdrawn(text: string): {
  text: string;
  note: string | null;
} {
  const m = NOTE_RE.exec(text);
  if (!m) return { text, note: null };
  return { text: text.slice(0, m.index), note: m[1]! };
}
