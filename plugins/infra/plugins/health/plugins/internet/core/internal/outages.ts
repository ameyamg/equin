import { z } from "zod";
import { liveValue } from "@plugins/network/plugins/live/core";
import { cappedList } from "@plugins/packages/plugins/list-bound/core";

/** The `HealthReport.Cause` id rows name in `causedBy.cause`. */
export const INTERNET_CAUSE = "internet";

/**
 * How many outages the value keeps, newest last. A failure older than the
 * oldest kept outage is no longer explained — by then its row has retried.
 */
export const OUTAGES_MAX = 20;

/** One stretch this backend found the internet unreachable: `to` unset while it lasts. */
export const InternetOutageSchema = z.object({
  /** Epoch ms: the earliest failure the confirming probe answered, else the probe's start. */
  from: z.number(),
  /** Epoch ms: when a probe got through again. Unset while the outage lasts. */
  to: z.number().optional(),
});
export type InternetOutage = z.infer<typeof InternetOutageSchema>;

export const InternetOutagesSchema = z.object({
  outages: cappedList(InternetOutageSchema, { max: OUTAGES_MAX }),
});
export type InternetOutages = z.infer<typeof InternetOutagesSchema>;

/**
 * This backend's recent internet outages, oldest first: what the health
 * report's `internet` cause folds failures against. Kept in the backend's
 * memory, so a restart starts empty — a row failing again re-probes.
 */
export const internetOutages = liveValue("internet.outages", {
  schema: InternetOutagesSchema,
});
