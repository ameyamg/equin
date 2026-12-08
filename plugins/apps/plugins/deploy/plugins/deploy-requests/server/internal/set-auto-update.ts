import { eq } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { HttpError, implement } from "@plugins/infra/plugins/endpoints/server";
import { _deployDeployments } from "@plugins/apps/plugins/deploy/plugins/deployments/server";
import { deploymentIdKind } from "@plugins/apps/plugins/deploy/plugins/deployments/core";
import { isKnownZone, localDay, setAutoUpdate, windowDue } from "../../core";
import { autoUpdate } from "./tables";

export const handleSetAutoUpdate = implement(
  setAutoUpdate,
  async ({ params, body }) => {
    if (!isKnownZone(body.zone)) {
      throw new HttpError(
        400,
        `"${body.zone}" is not a time zone (IANA, e.g. Europe/Paris)`,
      );
    }
    const [row] = await db
      .select({ id: _deployDeployments.id })
      .from(_deployDeployments)
      .where(eq(_deployDeployments.id, deploymentIdKind.key(params.id)));
    if (row === undefined) throw new HttpError(404, "Not found");
    // Turning it on (or moving it) past today's hour does not deploy at once:
    // today counts as had, and the first window is tomorrow's.
    const now = new Date();
    const today = windowDue(now, { ...body, lastWindowDay: null });
    const previous = await autoUpdate.get(row.id);
    await autoUpdate.upsert(row.id, {
      ...body,
      lastWindowDay: today.due
        ? localDay(now, body.zone)
        : (previous?.lastWindowDay ?? null),
    });
  },
);
