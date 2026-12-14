import { defineRetention } from "@plugins/infra/plugins/retention/server";
import { and, asc, eq, gte, lt, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@plugins/database/server";
import { _entityVersions } from "./tables";
import { lockEntityChain, materializeVersion } from "./chain";
import { VERSIONS_TTL_DAYS } from "./retention-ttl";
import type { VersionId } from "../../core";

// `entity_versions` is an unbounded-growth firehose: one row accrues per edit of
// a versioned entity. `recordVersion` coalesces edits inside a ~10-min window
// onto a single row, so growth is bounded per session — but the row count over
// time is not. The table has NO FK to any consumer (deliberately: the engine is
// domain-agnostic and the snapshot is opaque), so the only reclamation path today
// is the consumer calling `deleteVersions` on entity delete. A live,
// frequently-edited page therefore grows its history forever.
//
// 30-day TTL: unlike `_reports` (disposable telemetry, re-filed on recurrence),
// this is user-facing history, so the TTL is generous. 30 days matches Notion's
// free-tier page-history semantics — the product this feature is modelled on.
//
// PINNED ROWS ARE NOT SPARED — the sweep is unscoped, no `where`. `recordVersion`
// with `{ pin: true }` has exactly one caller: `handle-restore-version.ts`, which
// pins the machine-created "Before restore" undo point so the post-restore
// auto-snapshot can't coalesce over it. A 90-day-old "Before restore" point is no
// more precious than a 90-day-old auto-snapshot. Sparing pinned rows (the
// `where: eq(pinned, false)` analogue of reports' `taskId IS NULL` scope) would
// leave one immortal row per restore click — the table would stay unbounded,
// defeating the policy. If a manual "named version" feature ever lands, the
// protective scope should key off a NEW `user_created` flag, not off `pinned`,
// which is an internal coalescing barrier.
//
// Accepted semantic: a page untouched for >30 days loses its entire timeline (the
// dialog goes empty, restore becomes impossible). Intended. Nothing is lost that
// the live entity doesn't still hold — versions are only useful as *past* states.
//
// `perWorktree: true`: `entity_versions` lives in the per-worktree DB fork, so
// each backend sweeps its own rows; main-only would leave every fork unbounded.
//
// DELTAS: a kept version may be a delta on a version the sweep deletes;
// `beforeSweep` stores each such version whole first (`rebaseSurvivors`).
//
// This `defineRetention` call IS `entity_versions`'s growth bound — there is no
// separate "firehose" declaration to make. The bound is recorded in the
// growth-bound registry only when `entityVersionsRetention` is mounted in
// `register: [...]` (see `../index.ts`), so a defined-but-unmounted policy records
// nothing rather than lying about coverage.
export const entityVersionsRetention = defineRetention({
  table: _entityVersions,
  column: "createdAt",
  ttlDays: VERSIONS_TTL_DAYS,
  perWorktree: true,
  beforeSweep: rebaseSurvivors,
});

/**
 * A version kept by the sweep may build on one it deletes (`delta.ts`): store
 * each such version whole first, and drop it and what it built on from the
 * `bases` of the versions after it, so every kept version still reads.
 * Idempotent (a rebased version is a keyframe); a throw leaves the rows for
 * the next tick.
 */
export async function rebaseSurvivors(cutoff: Date): Promise<void> {
  const keyframe = alias(_entityVersions, "keyframe");
  const entities = await db
    .selectDistinct({
      sourceId: _entityVersions.sourceId,
      entityId: _entityVersions.entityId,
    })
    .from(_entityVersions)
    .innerJoin(keyframe, sql`${keyframe.id} = ${_entityVersions.bases}->>0`)
    .where(
      and(
        gte(_entityVersions.createdAt, cutoff),
        lt(keyframe.createdAt, cutoff),
      ),
    );
  for (const e of entities) {
    await db.transaction(async (tx) => {
      await lockEntityChain(tx, e.sourceId, e.entityId);
      const rows = await tx
        .select({
          id: _entityVersions.id,
          bases: _entityVersions.bases,
          createdAt: _entityVersions.createdAt,
        })
        .from(_entityVersions)
        .where(
          and(
            eq(_entityVersions.sourceId, e.sourceId),
            eq(_entityVersions.entityId, e.entityId),
          ),
        )
        .orderBy(asc(_entityVersions.createdAt));
      const byId = new Map(rows.map((r) => [r.id, r]));
      const expired = (id: VersionId) => {
        const r = byId.get(id);
        if (r === undefined)
          throw new Error(
            `history: a kept version of ${e.sourceId}/${e.entityId} builds on ${id}, which is gone`,
          );
        return r.createdAt < cutoff;
      };
      for (const r of rows) {
        if (r.createdAt < cutoff || r.bases.length === 0) continue;
        if (!expired(r.bases[0]!)) continue;
        const [stored] = await tx
          .select({ snapshot: _entityVersions.snapshot })
          .from(_entityVersions)
          .where(eq(_entityVersions.id, r.id));
        const whole = await materializeVersion(tx, {
          id: r.id,
          bases: r.bases,
          snapshot: stored!.snapshot,
        });
        await tx
          .update(_entityVersions)
          .set({ snapshot: whole, bases: [] })
          .where(eq(_entityVersions.id, r.id));
        r.bases = [];
        // The versions after it build on it: they now start there.
        for (const later of rows) {
          const at = later.bases.indexOf(r.id);
          if (at < 0) continue;
          later.bases = later.bases.slice(at);
          await tx
            .update(_entityVersions)
            .set({ bases: later.bases })
            .where(eq(_entityVersions.id, later.id));
        }
      }
    });
  }
}
