/**
 * The text of `become_supervisor`'s answer, written by its tool and read back
 * by the transcript viewer, from this one place so the two cannot drift. A
 * text the reader does not recognise stays text.
 */
export type BecomeSupervisorAnswer =
  /** The task now states the supervisor mandate. */
  | { kind: "switched" }
  /** Nothing changed; `message` says why. */
  | { kind: "refused"; message: string };

export type ReadBecomeSupervisorAnswer =
  BecomeSupervisorAnswer | { kind: "text"; text: string };

const SWITCHED =
  "Switched: your task now states the supervisor mandate. Your new tools and the Supervisor instructions arrive as your next message; read them, then plan the child tasks.";

export function formatBecomeSupervisorAnswer(
  answer: BecomeSupervisorAnswer,
): string {
  return answer.kind === "switched" ? SWITCHED : `Refused: ${answer.message}`;
}

export function readBecomeSupervisorAnswer(
  text: string,
): ReadBecomeSupervisorAnswer {
  if (text.startsWith("Switched: your task now states the supervisor mandate"))
    return { kind: "switched" };
  if (text.startsWith("Refused: "))
    return { kind: "refused", message: text.slice("Refused: ".length) };
  return { kind: "text", text };
}
