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
  type ManualValue,
} from "../../core";
import { loadMeters } from "./served";
import { scheduleUnconfirmed } from "./unconfirmed";
import { _billingCustomMeters, _billingManualEntries } from "./tables";

/**
 * A value typed for a meter of `kind`: a reading of the same kind (or that it
 * is not held), else the write is refused.
 */
function assertKind(meter: string, kind: string, value: ManualValue): void {
  if (value.kind !== "not-held" && value.kind !== kind)
    throw new HttpError(
      400,
      `${meter} is a ${kind} meter; a ${value.kind} reading cannot be its value`,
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
    const decl = row.meter;
    assertKind(body.meter, decl.kind, body.value);
    assertFutureDates(body.meter, body.value, new Date());
    await db.transaction(async (tx) => {
      const [entry] = await tx
        .insert(_billingManualEntries)
        .values({ meter: body.meter, reading: body.value })
        .returning({ enteredAt: _billingManualEntries.enteredAt });
      await scheduleUnconfirmed(
        tx,
        body.meter,
        decl,
        body.value,
        entry!.enteredAt,
      );
    });
  },
);

/**
 * A typed value's dates are ahead of it: the NEXT renewal, reset or expiry.
 * One already passed would lapse the value the moment it is saved.
 */
function assertFutureDates(meter: string, value: ManualValue, now: Date): void {
  if (value.kind === "not-held") return;
  const dates: [string, string | null | undefined][] =
    value.kind === "plan"
      ? [
          ["renews", value.renewsAt],
          ["its limit resets", value.extra?.resetsAt],
        ]
      : value.kind === "balance"
        ? [["expires", value.expiresAt]]
        : value.kind === "quota"
          ? [["resets", value.resetsAt]]
          : [];
  for (const [what, at] of dates)
    if (at != null && Date.parse(at) <= now.getTime())
      throw new HttpError(
        400,
        `${meter}: the date it ${what} (${at}) has passed — type the next one`,
      );
}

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
    assertFutureDates(body.label, body.reading, new Date());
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
    await db.transaction(async (tx) => {
      await tx.insert(_billingCustomMeters).values({
        id,
        provider: body.provider,
        account: "",
        consoleUrl: body.consoleUrl,
        meter,
      });
      const [entry] = await tx
        .insert(_billingManualEntries)
        .values({ meter: id, reading: body.reading })
        .returning({ enteredAt: _billingManualEntries.enteredAt });
      await scheduleUnconfirmed(tx, id, meter, body.reading, entry!.enteredAt);
    });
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
