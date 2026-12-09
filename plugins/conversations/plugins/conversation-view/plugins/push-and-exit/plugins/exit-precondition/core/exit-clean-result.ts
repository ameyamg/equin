import { z } from "zod";
import { wholeList } from "@plugins/packages/plugins/list-bound/core";

/**
 * What one `exit_clean` call did, as the tool writes it and the transcript
 * card reads it back — one schema, so the card draws the call's real outcome
 * instead of guessing it from the call alone:
 * - `closing`: accepted — the conversation closes once this turn ends;
 * - `refused`: something must be settled first (each refusal says what);
 *   nothing changed, the conversation stays open.
 */
export const ExitCleanOutcomeSchema = z.discriminatedUnion("outcome", [
  z.object({ outcome: z.literal("closing") }),
  z.object({
    outcome: z.literal("refused"),
    refusals: wholeList(z.string(), {
      reason: "one per exit precondition that refused: a handful at most",
    }),
  }),
]);
export type ExitCleanOutcome = z.infer<typeof ExitCleanOutcomeSchema>;

/**
 * A result written before the outcome was typed: `{ ok: true, deferred }` was
 * the only JSON one (an accepted close); a refusal then was prose, which no
 * schema reads.
 */
const LegacyClosingSchema = z.object({
  ok: z.literal(true),
  deferred: z.string(),
});

/**
 * The tool's result text: the outcome as one JSON line (what the card reads),
 * then a blank line and the same outcome in words (what the agent reads).
 */
export function formatExitCleanResult(outcome: ExitCleanOutcome): string {
  const words =
    outcome.outcome === "closing"
      ? "Closing: this conversation closes once this turn ends."
      : `Refused: settle this first, then call exit_clean again.\n\n${outcome.refusals.join("\n\n")}`;
  return `${JSON.stringify(outcome)}\n\n${words}`;
}

/**
 * Read an `exit_clean` result text back: its outcome, or `unknown` when the
 * text holds none (a refusal written before the outcome was typed).
 */
export function readExitCleanResult(
  text: string,
): ExitCleanOutcome | { outcome: "unknown" } {
  const [head = ""] = text.split("\n\n", 1);
  let json: unknown;
  try {
    json = JSON.parse(head);
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    return { outcome: "unknown" };
  }
  const typed = ExitCleanOutcomeSchema.safeParse(json);
  if (typed.success) return typed.data;
  if (LegacyClosingSchema.safeParse(json).success)
    return { outcome: "closing" };
  return { outcome: "unknown" };
}
