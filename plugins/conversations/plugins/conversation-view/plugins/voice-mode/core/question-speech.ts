/** One question of an AskUserQuestion call, as voice mode needs it. */
export interface SpokenQuestion {
  question: string;
  options: readonly { label: string }[];
  multiSelect: boolean;
}

/**
 * What the voice says for the agent's questions: each question, then its
 * option labels as one sentence ("Push it now, wait, or drop it?"). The
 * user answers by talking; a spoken reply goes in the question's place like
 * any message.
 */
export function questionSentences(
  questions: readonly SpokenQuestion[],
): string[] {
  const said: string[] = [];
  for (const q of questions) {
    const question = q.question.trim();
    if (question) said.push(question);
    const labels = q.options.map((o) => o.label.trim()).filter(Boolean);
    if (labels.length === 0) continue;
    const list = spokenList(labels, q.multiSelect ? "and" : "or");
    said.push(
      q.multiSelect ? `You can pick several: ${list}.` : `${capital(list)}?`,
    );
  }
  return said;
}

/** "a", "a or b", "a, b, or c". */
function spokenList(items: readonly string[], joiner: "and" | "or"): string {
  if (items.length === 1) return items[0]!;
  if (items.length === 2) return `${items[0]} ${joiner} ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, ${joiner} ${items.at(-1)}`;
}

function capital(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
