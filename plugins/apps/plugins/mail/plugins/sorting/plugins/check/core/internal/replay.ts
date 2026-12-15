import { z } from "zod";
import { defineEndpoint } from "@plugins/infra/plugins/endpoints/core";
import { cappedList } from "@plugins/packages/plugins/list-bound/core";
import { CheckNumbersSchema } from "./numbers";
import { SAMPLE_MAX } from "./review";

// The replay (design §5): the checked messages sorted again with the
// current prompt, from their stored bodies, and the same numbers printed
// beside the ones the sample was drawn with. Run before changing the
// prompt. Streamed (NDJSON): it makes a
// model call per 8 messages, longer than one request may stay idle.

const SortSchema = z.object({ bundle: z.string(), needs: z.boolean() });

export const ReplayResultSchema = z.object({
  /** The numbers of the sorts the sample was drawn with. */
  before: CheckNumbersSchema,
  /** The same answers against the replayed sorts. */
  after: CheckNumbersSchema,
  /** Messages whose sort moved (ids only: no mail text leaves the computer's own DB). */
  changed: cappedList(
    z.object({
      id: z.string(),
      before: SortSchema,
      after: SortSchema,
      /** The replayed fact differs from the one judged (it counts as unjudged). */
      factChanged: z.boolean(),
      /** The fact's kind as drawn and as replayed (null: none), so a fact that only reworded can be told from one that changed kind. */
      factKind: z.object({
        before: z.string().nullable(),
        after: z.string().nullable(),
      }),
    }),
    { max: SAMPLE_MAX },
  ),
  /** Checked messages not replayed (their thread is gone, or an answer was unusable). */
  skipped: z.number().int(),
  /** Model calls made. */
  calls: z.number().int(),
});
export type ReplayResult = z.infer<typeof ReplayResultSchema>;

export const ReplayFrameSchema = z.union([
  /** Bodies read (from Mail's store, else Gmail at its quota's pace: a fork holds none). */
  z.object({
    reading: z.object({ done: z.number().int(), of: z.number().int() }),
  }),
  z.object({
    progress: z.object({ done: z.number().int(), of: z.number().int() }),
  }),
  z.object({ result: ReplayResultSchema }),
  z.object({ error: z.string() }),
]);
export type ReplayFrame = z.infer<typeof ReplayFrameSchema>;

/** Replay the checked sample (NDJSON frames: {@link ReplayFrameSchema}). */
export const replaySortSample = defineEndpoint({
  route: "POST /api/mail/sorting-check/replay",
  needsMachine: { feature: "Mail sorting check" },
});
