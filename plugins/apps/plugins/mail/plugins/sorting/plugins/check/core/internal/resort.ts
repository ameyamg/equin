import { z } from "zod";
import { defineEndpoint } from "@plugins/infra/plugins/endpoints/core";

// The re-sort (the user's V18 tuning): the WHOLE sample sorted again the
// replay's way, by the job `mail-sorting-check.resort`, and written into it
// — each moved message's sort replaced, and a checked one whose answer no
// longer matches its new sort (its fact moved, or its bundle or needs-you
// differ from the answer) unchecked again, so "Next unchecked" walks only
// what moved plus what was never checked. A checked message whose new sort
// is the answer given keeps it. Its state rides on the sample's status.

export const ResortStateSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("running"), startedAt: z.iso.datetime() }),
  z.object({
    state: z.literal("done"),
    at: z.iso.datetime(),
    /** Sampled messages whose sort moved (bundle, needs you or fact). */
    moved: z.number().int(),
    /** Of those, checked ones unchecked again: their answer no longer matches. */
    reopened: z.number().int(),
    /** Sampled messages not sorted again (their thread is gone, or an answer was unusable). */
    skipped: z.number().int(),
  }),
  z.object({
    state: z.literal("failed"),
    at: z.iso.datetime(),
    error: z.string(),
  }),
]);
export type ResortState = z.infer<typeof ResortStateSchema>;

/** Re-sort the sample with the current prompt (a job; 409 while one runs). */
export const resortSortSample = defineEndpoint({
  route: "POST /api/mail/sorting-check/resort",
  response: z.object({}),
  needsMachine: { feature: "Mail sorting check" },
});
