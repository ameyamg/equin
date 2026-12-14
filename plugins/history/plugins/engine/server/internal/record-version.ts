import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { canonicalJson } from "@plugins/network/plugins/live/plugins/canonical-params/core";
import { getHistorySource } from "./registry";
import { VERSION_CHAIN_MAX, versionIdKind, type VersionId } from "../../core";
import { _entityVersions } from "./tables";
import { lockEntityChain, readChainTip, type VersionsDb } from "./chain";
import { VERSIONS_TTL_DAYS } from "./retention-ttl";
import { applySnapshotDelta, diffSnapshot, type KeyedMembers } from "./delta";

// Notion-style time bucketing: edits within one ~10-min active-editing window
// collapse onto a single version rather than minting one per save.
const WINDOW_MS = 10 * 60 * 1000;

/**
 * Capture a version of `entityId` within `sourceId`. Coalesces by time bucket:
 * if the newest version is within `WINDOW_MS`, overwrite it in place (sliding
 * the `createdAt` to now, so a long session yields one version timestamped at
 * the last edit); otherwise insert a new version.
 *
 * `opts.pin` records the version as an immutable checkpoint (never coalesced
 * over) — used for the pre-restore undo point so it always survives as a
 * distinct timeline entry. `opts.label` overrides the source-provided label.
 *
 * A source declaring `coalesce: false` never coalesces: every call inserts.
 *
 * A source declaring `keyedMembers` has a version stored as what changed
 * since the one before it (`delta.ts`, `storedForm`), so a version costs its
 * edit, not the entity's size.
 *
 * Coalescing targets the newest *unpinned* version: pinned checkpoints (and any
 * auto-snapshot taken after one) are never overwritten, so a post-restore
 * snapshot lands as a new row rather than clobbering the "Before restore" point.
 *
 * No-ops if the source is unregistered (self-heals a stale binding).
 */
export async function recordVersion(
  sourceId: string,
  entityId: string,
  opts?: { pin?: boolean; label?: string },
): Promise<void> {
  const source = getHistorySource(sourceId);
  if (!source) return;

  const captured = await source.serialize(entityId);
  if (!captured) return; // source declined (e.g. entity deleted) — skip cleanly
  const { snapshot, label, author } = captured;
  const finalLabel = opts?.label ?? label ?? null;
  const finalAuthor = author ?? null;
  const now = new Date();

  await db.transaction(async (tx) => {
    await lockEntityChain(tx, sourceId, entityId);
    // A pin is a timeline barrier: coalesce only into the ABSOLUTE newest
    // version, and only when it is unpinned. A pinned newest row forces a
    // fresh insert (never overwrite the checkpoint, and never reach behind it
    // into an older auto-snapshot). A pinned record never coalesces.
    const [newest] = await tx
      .select({
        id: _entityVersions.id,
        bases: _entityVersions.bases,
        pinned: _entityVersions.pinned,
        createdAt: _entityVersions.createdAt,
      })
      .from(_entityVersions)
      .where(
        and(
          eq(_entityVersions.sourceId, sourceId),
          eq(_entityVersions.entityId, entityId),
        ),
      )
      .orderBy(desc(_entityVersions.createdAt))
      .limit(1);

    const coalesceInto =
      opts?.pin !== true &&
      source.coalesce !== false &&
      newest !== undefined &&
      !newest.pinned &&
      now.getTime() - newest.createdAt.getTime() < WINDOW_MS
        ? newest
        : undefined;
    // The version this one follows: what the coalesced row followed, or the newest.
    const previous = coalesceInto
      ? (coalesceInto.bases.at(-1) ?? null)
      : (newest?.id ?? null);
    const stored = await storedForm(
      tx,
      source.keyedMembers,
      previous,
      snapshot,
      now,
    );

    if (coalesceInto) {
      await tx
        .update(_entityVersions)
        .set({
          snapshot: stored.snapshot,
          bases: stored.bases,
          label: finalLabel,
          author: finalAuthor,
          createdAt: now,
        })
        .where(eq(_entityVersions.id, coalesceInto.id));
    } else {
      await tx.insert(_entityVersions).values({
        id: versionIdKind.mint(),
        sourceId,
        entityId,
        snapshot: stored.snapshot,
        bases: stored.bases,
        label: finalLabel,
        author: finalAuthor,
        pinned: opts?.pin === true,
        createdAt: now,
      });
    }
  });
}

/**
 * How a version is stored: a delta on `previous` when the source keys records
 * and the delta keeps the chain cheap to read, else whole (a keyframe). A
 * keyframe is taken once the chain's deltas would outweigh the keyframe they
 * build on, or reach {@link VERSION_CHAIN_MAX} — so storage stays within about
 * twice what the edits changed, and reading any version within about twice
 * the entity's size.
 *
 * Nor is a delta built on a keyframe within a day of the retention sweep's
 * cutoff: the sweep deletes without this lock, so a delta written while it
 * runs could land on a version it is deleting. A day older than any sweep
 * takes, and every kept version built before the sweep starts is stored
 * whole by its `beforeSweep`.
 */
async function storedForm(
  tx: VersionsDb,
  keyed: KeyedMembers | undefined,
  previous: VersionId | null,
  snapshot: unknown,
  now: Date,
): Promise<{ snapshot: unknown; bases: VersionId[] }> {
  const whole = { snapshot, bases: [] };
  if (keyed === undefined || previous === null) return whole;
  const tip = await readChainTip(tx, previous);
  if (tip.basesOfNext.length > VERSION_CHAIN_MAX) return whole;
  const keyframeAgeMs = now.getTime() - tip.keyframeCreatedAt.getTime();
  if (keyframeAgeMs > (VERSIONS_TTL_DAYS - 1) * DAY_MS) return whole;
  const delta = diffSnapshot(tip.state, snapshot, keyed);
  if (delta === null) return whole;
  const bytes = JSON.stringify(delta).length;
  if (tip.deltaBytes + bytes > tip.keyframeBytes) return whole;
  // Loud: a delta that does not rebuild the snapshot would corrupt every
  // version after it, silently.
  if (
    canonicalJson(applySnapshotDelta(tip.state, delta)) !==
    canonicalJson(snapshot)
  )
    throw new Error(
      "history: a version's delta does not rebuild its snapshot; refusing to store it",
    );
  return { snapshot: delta, bases: tip.basesOfNext };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Remove all versions for the given entities within a source (e.g. on entity
 * delete). Mirrors search's `deleteSearchDocs` so consumers never touch the
 * engine table directly.
 */
export async function deleteVersions(
  sourceId: string,
  entityIds: string[],
): Promise<void> {
  if (entityIds.length === 0) return;
  await db
    .delete(_entityVersions)
    .where(
      and(
        eq(_entityVersions.sourceId, sourceId),
        inArray(_entityVersions.entityId, entityIds),
      ),
    );
}
