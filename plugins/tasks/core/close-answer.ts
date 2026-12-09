/**
 * The text of `close_task`'s answer, written by push-and-exit/close-task's tool and read back by the
 * transcript viewer, from this one place so the two cannot drift. A text the
 * reader does not recognise stays text.
 */
export type CloseTaskAnswer =
  /** Accepted: the task's latest conversation closes as `exit_clean` would. */
  | { kind: "closing"; taskId: string; conversationId: string }
  /** The task's latest conversation was already closed. */
  | { kind: "nothing-to-close"; taskId: string }
  /** Refused, nothing changed; `message` says why. */
  | { kind: "refused"; message: string };

export type ReadCloseTaskAnswer =
  CloseTaskAnswer | { kind: "text"; text: string };

export function formatCloseTaskAnswer(answer: CloseTaskAnswer): string {
  switch (answer.kind) {
    case "closing":
      return `Closing ${answer.conversationId} as \`exit_clean\` would: ${answer.taskId} settles once the close runs; you hear its \`settled\` event.`;
    case "nothing-to-close":
      return `Nothing to close: ${answer.taskId}'s latest conversation is not open.`;
    case "refused":
      return `Refused — nothing changed: ${answer.message}`;
  }
}

export function readCloseTaskAnswer(text: string): ReadCloseTaskAnswer {
  const closing = /^Closing (\S+) as `exit_clean` would: (\S+) settles/.exec(
    text,
  );
  if (closing)
    return {
      kind: "closing",
      conversationId: closing[1]!,
      taskId: closing[2]!,
    };
  const nothing = /^Nothing to close: (\S+)'s latest conversation/.exec(text);
  if (nothing) return { kind: "nothing-to-close", taskId: nothing[1]! };
  // Before the answer was typed a refusal also read `Refused: …` and
  // `Refused — nothing changed. …`.
  const refused = /^Refused(?: — nothing changed)?[:.] ([\s\S]*)$/.exec(text);
  if (refused) return { kind: "refused", message: refused[1]! };
  return { kind: "text", text };
}
