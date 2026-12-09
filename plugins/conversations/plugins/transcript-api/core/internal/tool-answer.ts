/**
 * The text of `transcript_paths`' answer, written by the tool (server) and
 * read back by its transcript card, from this one place so the two cannot
 * drift.
 */
export type TranscriptPathsAnswer =
  /** The conversation's session files, oldest first. */
  | { kind: "paths"; paths: readonly string[] }
  /** The id names no conversation. */
  | { kind: "no-conversation"; conversation: string }
  /** The conversation exists but has no session file on disk yet. */
  | { kind: "no-transcript"; conversation: string };

export type ReadTranscriptPathsAnswer =
  TranscriptPathsAnswer | { kind: "text"; text: string };

export function formatTranscriptPathsAnswer(
  answer: TranscriptPathsAnswer,
): string {
  switch (answer.kind) {
    case "paths":
      return answer.paths.join("\n");
    case "no-conversation":
      return `${answer.conversation} names no conversation.`;
    case "no-transcript":
      return `${answer.conversation} has no transcript on disk yet.`;
  }
}

export function readTranscriptPathsAnswer(
  text: string,
): ReadTranscriptPathsAnswer {
  const none = /^(\S+) names no conversation\.$/.exec(text);
  if (none) return { kind: "no-conversation", conversation: none[1]! };
  const empty = /^(\S+) has no transcript on disk yet\.$/.exec(text);
  if (empty) return { kind: "no-transcript", conversation: empty[1]! };
  const paths = text.split("\n").filter((l) => l !== "");
  if (paths.length > 0 && paths.every((p) => p.startsWith("/")))
    return { kind: "paths", paths };
  return { kind: "text", text };
}
