import { z } from "zod";
import { boolField } from "@plugins/fields/plugins/bool/plugins/config/core";
import { intField } from "@plugins/fields/plugins/int/plugins/config/core";
import { textField } from "@plugins/fields/plugins/text/plugins/config/core";
import { nullable } from "@plugins/fields/core";
import { defineExtensionShape } from "@plugins/infra/plugins/entity-extensions/core";
import { liveCollection } from "@plugins/network/plugins/live/core";
import { zoneWallClock } from "@plugins/packages/plugins/wall-clock/core";

/**
 * A deployment's auto-update window (`deploy_deployments_ext_auto_update`):
 * once a day, at `hour` o'clock in `zone`, a site behind main gets a deploy
 * request. No row: never set, which reads as off.
 */
export const autoUpdateShape = defineExtensionShape({
  key: "deploymentId",
  fields: {
    enabled: boolField(),
    /** The local hour the window opens, 0–23. */
    hour: intField({ min: 0, max: 23 }),
    /** IANA zone the hour is read in (DST-correct: read per tick, never a fixed offset). */
    zone: textField(),
    /**
     * The local day (`YYYY-MM-DD` in `zone`) the window last had its turn —
     * so it runs once a day, even from a tick that fired late or twice.
     */
    lastWindowDay: nullable(textField()),
  },
  serverOnly: ["lastWindowDay"],
});
export const AutoUpdateRowSchema = autoUpdateShape.schema;
export type AutoUpdateRow = z.infer<typeof AutoUpdateRowSchema>;

/** Every deployment's window, read whole: one row per deployment at most. */
export const autoUpdates = liveCollection("deploy.auto-updates", {
  from: autoUpdateShape,
  id: "deploymentId",
  all: {
    orderBy: [["deploymentId", "asc"]],
    unbounded: {
      reason:
        "one row per hand-made deployment (a handful of sites); the window job and a site's Settings read them",
      budget: 50,
    },
  },
});

/** The hour a new window opens when the user first turns it on. */
export const DEFAULT_AUTO_UPDATE_HOUR = 4;

/** Whether `zone` is an IANA zone this runtime can read a clock in. */
export function isKnownZone(zone: string): boolean {
  try {
    zoneWallClock(new Date(0), zone);
    return true;
  } catch (err) {
    if (err instanceof RangeError) return false;
    throw err;
  }
}

/** `now`'s date on `zone`'s clock, `YYYY-MM-DD`. */
export function localDay(now: Date, zone: string): string {
  const w = zoneWallClock(now, zone);
  return `${w.year}-${String(w.month).padStart(2, "0")}-${String(w.day).padStart(2, "0")}`;
}

/**
 * Whether today's window is due at `now`: on, its hour reached on its zone's
 * clock, and not yet had its turn today. A tick that fires late (a backend
 * down at the hour) still catches it; a second tick the same day does not
 * repeat it. Answers the day to record as had.
 */
export function windowDue(
  now: Date,
  row: {
    enabled: boolean;
    hour: number;
    zone: string;
    lastWindowDay: string | null;
  },
): { due: true; day: string } | { due: false } {
  if (!row.enabled) return { due: false };
  const day = localDay(now, row.zone);
  if (row.lastWindowDay === day) return { due: false };
  if (zoneWallClock(now, row.zone).hour < row.hour) return { due: false };
  return { due: true, day };
}
