import { z } from "zod";
import { jsonField } from "@plugins/fields/plugins/json/plugins/config/core";
import { textField } from "@plugins/fields/plugins/text/plugins/config/core";
import { defineExtensionShape } from "@plugins/infra/plugins/entity-extensions/core";
import { liveCollection } from "@plugins/network/plugins/live/core";

/** The fewest words a `said` citation quotes: a word or two ("yes", "go on")
 * is in almost every conversation, so it would prove no ask. */
export const SAID_MIN_WORDS = 3;

/**
 * What an agent cites when it files a task the user asked for (`add_task`'s
 * `user_request`): the user's own words in the filing conversation, or a
 * decision of the filer's task the user answered. Checked by the server before
 * the task is written — never taken on the agent's word.
 */
export const UserRequestCitationSchema = z.union([
  z
    .object({
      said: z
        .string()
        .trim()
        .refine((s) => s.split(/\s+/).length >= SAID_MIN_WORDS, {
          message: `quote at least ${SAID_MIN_WORDS} words of the user's message: a word or two ("yes", "go") is found in almost any conversation`,
        })
        .describe(
          `The user's own words (at least ${SAID_MIN_WORDS}), copied verbatim from a message they typed in THIS conversation (not your task's prompt). Matched case-insensitively, whitespace-collapsed, as a substring.`,
        ),
    })
    .strict(),
  z
    .object({
      decision: z
        .string()
        .trim()
        .min(1)
        .describe(
          "A decision of your task the user answered with a pick: its id (`dec-…`) or its label (`D23`). The pick and its note are recorded as the user's words.",
        ),
    })
    .strict(),
]);
export type UserRequestCitation = z.infer<typeof UserRequestCitationSchema>;

/** Where the user's ask was found — the record a reader opens to check it. */
export const UserRequestEvidenceSchema = z.discriminatedUnion("kind", [
  /** A message the user typed (turn-ledger kind `turn`). */
  z.object({ kind: z.literal("turn"), turnId: z.string() }),
  /** The user's answer in a decision's thread. */
  z.object({
    kind: z.literal("decision"),
    decisionId: z.string(),
    label: z.string(),
    exchangeId: z.string(),
  }),
]);
export type UserRequestEvidence = z.infer<typeof UserRequestEvidenceSchema>;

// The `tasks_ext_user_request` entity-extension table (1:1 per task): written
// once, by `add_task`, when the filing agent cited a user request the server
// found. No row on an agent-filed task = no user request recorded. A task a
// person filed has none either: its author (`human`) already says who asked.
export const taskUserRequestShape = defineExtensionShape({
  key: "taskId",
  fields: {
    /** The filing conversation, where the evidence lives. */
    conversationId: textField(),
    evidence: jsonField({ schema: UserRequestEvidenceSchema }),
    /** The user's words the evidence holds: the quoted part of their turn, or
     *  their decision answer (pick and note). */
    words: textField(),
  },
});

// Each task's recorded user request, by task id (lookup only).
export const taskUserRequests = liveCollection("task-user-requests", {
  from: taskUserRequestShape,
  id: "taskId",
});
