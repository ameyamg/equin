import { z } from "zod";
import { fieldsToZodObject, type FieldsRecord } from "@plugins/fields/core";
import { dateField } from "@plugins/fields/plugins/date/plugins/config/core";
import { textField } from "@plugins/fields/plugins/text/plugins/config/core";
import { defineEndpoint } from "@plugins/infra/plugins/endpoints/core";
import { entityRef } from "@plugins/infra/plugins/entities/core";
import { liveCollection } from "@plugins/network/plugins/live/core";
import type { HealthStatus } from "./types";

/**
 * One acknowledged row: the `acknowledge` key of the attention the user
 * acknowledged on it, and when. One per row — a status row's id, a set item's
 * `${setId}/${key}` — so acknowledging a changed condition replaces the old
 * key, and a key that no longer matches is simply inert.
 */
export const healthAcknowledgementFields = {
  /** The row's id in the report (a declared name, not a minted id). */
  rowId: textField(),
  ackKey: textField({ label: "Acknowledged condition" }),
  acknowledgedAt: dateField(),
} satisfies FieldsRecord;

export const healthAcknowledgementEntityRef = entityRef(
  "health_acknowledgement",
  healthAcknowledgementFields,
);

export const HealthAcknowledgementSchema = fieldsToZodObject(
  healthAcknowledgementFields,
);
export type HealthAcknowledgement = z.infer<typeof HealthAcknowledgementSchema>;

/**
 * Every acknowledged row. At most one per health row (dozens), so the window
 * is the whole table; `maxLimit` bounds it by construction. Preloaded at boot:
 * the dot must not flash amber while the acknowledgements are in flight.
 */
export const healthAcknowledgements = liveCollection(
  "health-report.acknowledgements",
  {
    from: healthAcknowledgementEntityRef,
    pick: ["ackKey"],
    carry: { pick: ["rowId", "acknowledgedAt"] },
    id: "rowId",
    sortable: ["acknowledgedAt"],
    default: { orderBy: [["acknowledgedAt", "desc"]], limit: 250 },
    maxLimit: 500,
    preload: "boot",
  },
);

export const AcknowledgeBodySchema = z.object({
  rowId: z.string().min(1),
  key: z.string().min(1),
});

/** Acknowledges `key` on `rowId` (upsert: replaces an earlier key). */
export const acknowledgeHealthEndpoint = defineEndpoint({
  route: "POST /api/health-report/acknowledge",
  body: AcknowledgeBodySchema,
});

export const UnacknowledgeBodySchema = z.object({
  rowId: z.string().min(1),
});

/** Forgets `rowId`'s acknowledgement (Undo): the row is amber again. */
export const unacknowledgeHealthEndpoint = defineEndpoint({
  route: "POST /api/health-report/unacknowledge",
  body: UnacknowledgeBodySchema,
});

/**
 * What the report shows for a row's status given its stored acknowledgement
 * (`loading` while the acknowledgements are not known yet):
 *
 * - an acknowledgeable `attention` whose key was acknowledged → `info`, marked
 *   `acknowledged` (grey, listed, not counted);
 * - the same while the acknowledgements are loading → not known yet, never an
 *   amber that flips to grey a moment later;
 * - anything else → as the row said (a changed key no longer matches).
 */
export function effectiveStatus(
  status: HealthStatus,
  stored: string | undefined | "loading",
): HealthStatus {
  if (status.state !== "attention" || status.acknowledge === undefined)
    return status;
  if (stored === "loading") return { state: "unknown" };
  if (stored !== status.acknowledge) return status;
  return {
    state: "info",
    summary: `${status.summary} · acknowledged`,
    ...(status.title === undefined ? {} : { title: status.title }),
    ...(status.transitioning === undefined
      ? {}
      : { transitioning: status.transitioning }),
    acknowledged: status.acknowledge,
  };
}
