import { z } from "zod";
import { restLabel } from "@plugins/apps/plugins/flashcards/plugins/memory/core";

/**
 * How the user last answered a card, as the thread's strip says it and the
 * agent is told it: missed earlier in this round; never answered in the
 * round's direction; wrong last time (step 0); or right, and how long it
 * then rested.
 */
export const LastAnswerSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("missed-now") }),
  z.object({ kind: z.literal("new") }),
  z.object({ kind: z.literal("wrong-before") }),
  z.object({ kind: z.literal("right"), rested: z.string() }),
]);
export type LastAnswer = z.infer<typeof LastAnswerSchema>;

/** `step`: the card's rung in the round's direction (null: never answered in it). */
export function lastAnswerOf(input: {
  missedThisRound: boolean;
  step: number | null;
}): LastAnswer {
  if (input.missedThisRound) return { kind: "missed-now" };
  if (input.step === null) return { kind: "new" };
  if (input.step === 0) return { kind: "wrong-before" };
  return { kind: "right", rested: restLabel(input.step) };
}

/** The last answer in words, for the agent. */
export function lastAnswerWords(a: LastAnswer): string {
  switch (a.kind) {
    case "missed-now":
      return "Answered wrong a few cards ago, in this round.";
    case "new":
      return "A new card: never answered before.";
    case "wrong-before":
      return "Answered wrong last time.";
    case "right":
      return `Answered right last time, then rested ${a.rested}.`;
  }
}
