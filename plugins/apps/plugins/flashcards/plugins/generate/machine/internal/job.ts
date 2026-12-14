import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "@plugins/database/server";
import {
  DeriveUnavailableError,
  type RefusedCard,
} from "@plugins/apps/plugins/flashcards/plugins/decks/server";
import {
  nodeIdKind,
  type DeckId,
  type NodeId,
} from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import {
  ClaudeCliError,
  ClaudeUsageLimitError,
} from "@plugins/infra/plugins/claude-cli/server";
import { defineJob } from "@plugins/infra/plugins/jobs/server";
import type { GenerationState } from "../../core";
import { generateForLesson, GenerationRefusedError } from "./generate";
import { _flashcardsGenerations } from "../../server";

/** The most characters of the refused cards a done row lists. */
const REFUSED_LIST_CHARS = 1500;

/**
 * One press of "10 more" on a lesson. Keyed by the lesson, so a second press
 * while it runs joins it. One attempt: a press the user can repeat is never
 * retried behind their back, and every end — written, refused, failed, the
 * worker gone — lands on the lesson's row for the button to show.
 */
export const generateMoreJob = defineJob({
  name: "flashcards.generate-more",
  description:
    "Writes more cards for a flashcards lesson when the user asks for them: a model writes them from the lesson's notes and the words the user already met, and only the ones that pass the deck's checks are added.",
  // seconds: one model call bounded by the generator's own timeoutMs, then one
  // deck write.
  hold: "seconds",
  input: z.object({ nodeId: nodeIdKind.schema }),
  event: z.never(),
  dedup: { key: (input) => input.nodeId },
  maxAttempts: 1,
  run: async ({ input }) => {
    try {
      const out = await generateForLesson(input.nodeId);
      await setGeneration(input.nodeId, {
        state: "done",
        added: out.added,
        refused: out.refused.length,
        message: refusedList(out.refused),
      });
    } catch (err) {
      const message = shownFailure(err);
      if (message === null) throw err; // onDead writes it, and it is reported.
      await setGeneration(input.nodeId, { state: "failed", message });
    }
  },
  // A run that ends any other way (an unexpected error, the worker gone).
  onDead: async ({ input, death }) => {
    await setGeneration(input.nodeId, {
      state: "failed",
      message: `Stopped: ${death.error}`,
    });
  },
});

/**
 * The failure a person is shown, for the failures that are not a bug here —
 * null for any other (thrown, reported, and shown by `onDead`).
 */
function shownFailure(err: unknown): string | null {
  if (err instanceof ClaudeUsageLimitError)
    return "Claude's usage limit is reached: try again once it resets.";
  // A failed model call (a timeout, an unusable answer) is already filed as a
  // report by claude-cli.
  if (err instanceof ClaudeCliError)
    return `The model call failed: ${err.message}`;
  if (err instanceof DeriveUnavailableError) return err.message;
  if (err instanceof GenerationRefusedError) return err.message;
  return null;
}

function refusedList(refused: readonly RefusedCard[]): string | null {
  if (refused.length === 0) return null;
  const all = refused.map((r) => `${r.text} (${r.reason})`).join("; ");
  return all.length <= REFUSED_LIST_CHARS
    ? `Refused: ${all}`
    : `Refused: ${all.slice(0, REFUSED_LIST_CHARS)}…`;
}

/** Write the lesson's generation row (an update: the press created it). */
async function setGeneration(
  nodeId: NodeId,
  row: {
    state: GenerationState;
    added?: number;
    refused?: number;
    message: string | null;
  },
): Promise<void> {
  await db
    .update(_flashcardsGenerations)
    .set({
      state: row.state,
      added: row.added ?? 0,
      refused: row.refused ?? 0,
      message: row.message,
    })
    .where(eq(_flashcardsGenerations.nodeId, nodeId));
}

/** A press: the lesson's row reads `running` from now until the run ends. */
export async function markRunning(
  nodeId: NodeId,
  deckId: DeckId,
): Promise<void> {
  const fresh = {
    state: "running" as const,
    added: 0,
    refused: 0,
    message: null,
  };
  await db
    .insert(_flashcardsGenerations)
    .values({ nodeId, deckId, ...fresh })
    .onConflictDoUpdate({ target: _flashcardsGenerations.nodeId, set: fresh });
}
