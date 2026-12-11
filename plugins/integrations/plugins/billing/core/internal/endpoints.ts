import { z } from "zod";
import { defineEndpoint } from "@plugins/infra/plugins/endpoints/core";
import { METER_KINDS, ManualValueSchema, ReadingSchema } from "./meters";

// The page's writes: what the user types for a manual meter, and the custom
// items they add. Reads are `billing.meters` (live), never these.

/**
 * A manual meter's new value from now on: a reading of the meter's kind, or
 * `{ kind: "not-held" }` — the user holds none of it.
 */
export const SetManualEntryBodySchema = z.object({
  /** `<service>.<meter>` of a manual meter — declared, or a custom item. */
  meter: z.string().min(1),
  value: ManualValueSchema,
});

export const setManualEntry = defineEndpoint({
  route: "POST /api/billing/manual-entries",
  body: SetManualEntryBodySchema,
});

/** A plan, credit, spend or quota no plugin declares, with its first value. */
export const AddCustomItemBodySchema = z.object({
  label: z.string().trim().min(1).max(120),
  /** Who bills it ("Netflix", "Hetzner"): the group it is listed under. */
  provider: z.string().trim().min(1).max(80),
  kind: z.enum(METER_KINDS),
  /** The provider's billing page, when there is one. */
  consoleUrl: z
    .string()
    .url()
    .refine((u) => /^https?:\/\//i.test(u), {
      message: "a billing page is an http(s) URL",
    })
    .nullable(),
  reading: ReadingSchema,
});

export const addCustomItem = defineEndpoint({
  route: "POST /api/billing/custom-items",
  body: AddCustomItemBodySchema,
  response: z.object({ id: z.string() }),
});

/** Forget a custom item and everything typed for it. */
export const deleteCustomItem = defineEndpoint({
  route: "DELETE /api/billing/custom-items/:id",
});

/** Read a live meter now (Refresh now): queues its read, which writes its new state. */
export const RefreshMeterBodySchema = z.object({
  /** `<service>.<meter>` of a live meter. */
  meter: z.string().min(1),
});

export const refreshMeter = defineEndpoint({
  route: "POST /api/billing/refresh",
  body: RefreshMeterBodySchema,
});

/**
 * Say whether the user uses a live meter's service at all: `held: false`
 * ("I don't use this") records it as not held — out of every total, never
 * read, never attention; `held: true` takes that back, and it is read again.
 */
export const SetLiveMeterHeldBodySchema = z.object({
  /** `<service>.<meter>` of a live meter. */
  meter: z.string().min(1),
  held: z.boolean(),
});

export const setLiveMeterHeld = defineEndpoint({
  route: "POST /api/billing/live-held",
  body: SetLiveMeterHeldBodySchema,
});
