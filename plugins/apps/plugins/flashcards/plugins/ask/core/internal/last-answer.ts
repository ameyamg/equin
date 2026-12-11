import { z } from "zod";
import {
  restLabel,
  type Memory,
} from "@plugins/apps/plugins/flashcards/plugins/memory/core";

/**
 * How the user last answered a card, as the thread's strip says it and the
 * agent is told it: missed earlier in this round; never answered in the
 * round's direction; wrong last time; or shaky / right last time, and how
 * long it then rested.
 */
export const LastAnswerSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("missed-now") }),
  z.object({ kind: z.literal("new") }),
  z.object({ kind: z.literal("wrong-before") }),
  z.object({ kind: z.literal("shaky"), rested: z.string() }),
  z.object({ kind: z.literal("right"), rested: z.string() }),
]);
export type LastAnswer = z.infer<typeof LastAnswerSchema>;

/** `memory`: the card's in the round's direction (null: never answered in it). */
export function lastAnswerOf(input: {
  missedThisRound: boolean;
  memory: Memory | null;
}): LastAnswer {
  const m = input.memory;
  if (input.missedThisRound) return { kind: "missed-now" };
  if (m === null) return { kind: "new" };
  if (m.lastAnswer === "wrong") return { kind: "wrong-before" };
  const rested = restLabel(m.fsrs.dueAt - m.lastAnsweredAt);
  return m.lastAnswer === "shaky"
    ? { kind: "shaky", rested }
    : { kind: "right", rested };
}

/** The last answer in words, for the agent. */
export function lastAnswerWords(a: LastAnswer): string {
  switch (a.kind) {
    case "missed-now":
      return "Answered wrong a few cards ago, in this round.";
    case "shaky":
      return `Answered right but unsure last time, then rested ${a.rested}.`;
    case "new":
      return "A new card: never answered before.";
    case "wrong-before":
      return "Answered wrong last time.";
    case "right":
      return `Answered right last time, then rested ${a.rested}.`;
  }
}
