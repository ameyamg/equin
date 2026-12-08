import { z } from "zod";

/** The report kind a cold exposure written often in a pushed set files. */
export const PUSHED_FOLD_WRITE_HOT_KIND = "pushed-fold-write-hot";

// The payload (the generic `data` jsonb column, validated on ingest): one
// side table folded into pushed sets that the change feed saw written past
// its budget — change-feed's `pushedFoldWriteHotSink` body.
export const PushedFoldWriteHotPayloadSchema = z.object({
  // The exposure's side table.
  table: z.string(),
  // The pushed collections folding it, by key.
  collections: z.array(z.string()).max(200),
  // More than this many routed writes in the window.
  budget: z.number().int(),
  windowMs: z.number().int(),
});
export type PushedFoldWriteHotPayload = z.infer<
  typeof PushedFoldWriteHotPayloadSchema
>;

// One exposure is one claim: one row per side table.
export function pushedFoldWriteHotFingerprint(
  data: PushedFoldWriteHotPayload,
): string {
  return `${PUSHED_FOLD_WRITE_HOT_KIND}:${data.table}`;
}
