import { eq, sql } from "drizzle-orm";
import type { Db } from "@plugins/database/server";
import { periodKey, periodResetsAt, type CountedQuotaDecl } from "../../core";
import { _billingCounts } from "./tables";

/** One charge, resolved to its meter: `units` on `<service>.<meter>`. */
export interface CountedCharge {
  meter: string;
  decl: CountedQuotaDecl;
  units: number;
}

/** One meter's count moved by a charge: from `before` to `after` in `periodKey`. */
export interface CountedMove {
  meter: string;
  decl: CountedQuotaDecl;
  periodKey: string;
  before: number;
  after: number;
}

/** A blocking quota that refused a charge: `used` of its limit in `periodKey`, as read after the refusal. */
export interface RefusedCharge {
  meter: string;
  decl: CountedQuotaDecl;
  periodKey: string;
  used: number;
  resetsAt: string | null;
}

/** What counting a call's charges answered. */
export type ChargeOutcome =
  { ok: true; counted: CountedMove[] } | { ok: false; refused: RefusedCharge };

/** Thrown inside the counting transaction to roll back every charge of a refused call. */
class QuotaRefused extends Error {
  override name = "QuotaRefused";
  constructor(
    readonly charge: CountedCharge,
    readonly periodKey: string,
  ) {
    super(`${charge.meter} is spent`);
  }
}

/**
 * Count a call's charges, all or none, in the periods `now` falls in. Each is
 * one atomic upsert answering the new count; a blocking quota's upsert adds
 * nothing when the sum would pass its limit, and then the whole call is
 * refused (every charge rolled back). An `allow-overage` quota always counts.
 *
 * Charges are counted in meter-id order, so two calls charging the same
 * meters in different orders cannot deadlock on each other's rows.
 */
export async function chargeMeters(
  db: Db,
  charges: readonly CountedCharge[],
  now: Date,
): Promise<ChargeOutcome> {
  for (const c of charges)
    if (!Number.isSafeInteger(c.units) || c.units <= 0)
      throw new Error(
        `[billing] ${c.meter}: a charge is a positive whole number of ${c.decl.unit}, got ${c.units}`,
      );
  const ordered = [...charges].sort((a, b) =>
    a.meter < b.meter ? -1 : a.meter > b.meter ? 1 : 0,
  );
  try {
    const counted = await db.transaction(async (tx) => {
      const moves: CountedMove[] = [];
      for (const c of ordered) {
        const key = periodKey(c.decl.period, now);
        const block = c.decl.onLimit === "block";
        const refuse = (): never => {
          throw new QuotaRefused(c, key);
        };
        if (block && c.units > c.decl.limit) refuse();
        const rows = await tx
          .insert(_billingCounts)
          .values({
            countKey: `${c.meter}@${key}`,
            meter: c.meter,
            periodKey: key,
            units: c.units,
          })
          .onConflictDoUpdate({
            target: _billingCounts.countKey,
            set: {
              units: sql`${_billingCounts.units} + ${c.units}`,
              lastCountedAt: sql`now()`,
            },
            ...(block
              ? {
                  setWhere: sql`${_billingCounts.units} + ${c.units} <= ${c.decl.limit}`,
                }
              : {}),
          })
          .returning({ units: _billingCounts.units });
        const row = rows[0];
        if (row === undefined) refuse();
        moves.push({
          meter: c.meter,
          decl: c.decl,
          periodKey: key,
          before: row!.units - c.units,
          after: row!.units,
        });
      }
      return moves;
    });
    return { ok: true, counted };
  } catch (err) {
    if (!(err instanceof QuotaRefused)) throw err;
    const { charge, periodKey: key } = err;
    // The count the refusal saw, read after the rollback: what the refusal's
    // report says (another call may have moved it since — a report, not a gate).
    const [row] = await db
      .select({ units: _billingCounts.units })
      .from(_billingCounts)
      .where(eq(_billingCounts.countKey, `${charge.meter}@${key}`));
    const resetsAt = periodResetsAt(charge.decl.period, key);
    return {
      ok: false,
      refused: {
        meter: charge.meter,
        decl: charge.decl,
        periodKey: key,
        used: row?.units ?? 0,
        resetsAt: resetsAt === null ? null : resetsAt.toISOString(),
      },
    };
  }
}
