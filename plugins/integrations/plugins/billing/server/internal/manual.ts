import { eq } from "drizzle-orm";
import { db, writeAtomically } from "@plugins/database/server";
import { HttpError, implement } from "@plugins/infra/plugins/endpoints/server";
import {
  addCustomItem,
  CUSTOM_SERVICE,
  deleteCustomItem,
  manual,
  METERS_MAX,
  setManualEntry,
  type Reading,
} from "../../core";
import { loadMeters } from "./served";
import { _billingCustomMeters, _billingManualEntries } from "./tables";

/** A reading typed for a meter of `kind`: the same kind, or the write is refused. */
function assertKind(meter: string, kind: string, reading: Reading): void {
  if (reading.kind !== kind)
    throw new HttpError(
      400,
      `${meter} is a ${kind} meter; a ${reading.kind} reading cannot be its value`,
    );
}

/**
 * A manual meter's new value. The meter must be manual — declared by a
 * plugin or added on the page; a counted or live meter's value is not typed.
 */
export const handleSetManualEntry = implement(
  setManualEntry,
  async ({ body }) => {
    const row = (await loadMeters()).find((m) => m.id === body.meter);
    if (row === undefined) throw new HttpError(404, `No meter ${body.meter}`);
    if (row.meter.source !== "manual")
      throw new HttpError(
        400,
        `${body.meter} is ${row.meter.source}: only a manual meter's value is typed`,
      );
    assertKind(body.meter, row.meter.kind, body.reading);
    await db
      .insert(_billingManualEntries)
      .values({ meter: body.meter, reading: body.reading });
  },
);

/** `Netflix Premium` → `netflix-premium`: the custom item's id, readable in reports and URLs. */
function slugOf(label: string): string {
  const slug = label
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return slug === "" ? "item" : slug;
}

/** A custom item and its first value, in one transaction. */
export const handleAddCustomItem = implement(
  addCustomItem,
  async ({ body }) => {
    assertKind(body.label, body.kind, body.reading);
    const existing = await loadMeters();
    if (existing.length >= METERS_MAX)
      throw new HttpError(
        409,
        `The page lists at most ${METERS_MAX} meters; delete a custom item first`,
      );
    const taken = new Set(existing.map((m) => m.id));
    const base = `${CUSTOM_SERVICE}.${slugOf(body.label)}`;
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
    const meter = manual({
      kind: body.kind,
      label: body.label,
      why: "Added on this page: no plugin knows about it.",
    });
    await writeAtomically(db, [
      db.insert(_billingCustomMeters).values({
        id,
        provider: body.provider,
        account: "",
        consoleUrl: body.consoleUrl,
        meter,
      }),
      db
        .insert(_billingManualEntries)
        .values({ meter: id, reading: body.reading }),
    ]);
    return { id };
  },
);

/** Forget a custom item and its entries. A declared meter cannot be deleted here. */
export const handleDeleteCustomItem = implement(
  deleteCustomItem,
  async ({ params }) => {
    const [found] = await db
      .select({ id: _billingCustomMeters.id })
      .from(_billingCustomMeters)
      .where(eq(_billingCustomMeters.id, params.id));
    if (found === undefined)
      throw new HttpError(404, `No custom item ${params.id}`);
    await writeAtomically(db, [
      db
        .delete(_billingCustomMeters)
        .where(eq(_billingCustomMeters.id, params.id)),
      db
        .delete(_billingManualEntries)
        .where(eq(_billingManualEntries.meter, params.id)),
    ]);
  },
);
