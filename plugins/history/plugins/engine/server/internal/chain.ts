import { eq, inArray, sql } from "drizzle-orm";
import type { db } from "@plugins/database/server";
import type { VersionId } from "../../core";
import { applySnapshotDelta, type SnapshotDelta } from "./delta";
import { _entityVersions } from "./tables";

// A stored version is a FULL snapshot (`bases` empty — a keyframe) or a delta
// on the last of its `bases`, which name every version it builds on back to a
// keyframe (`delta.ts`). Reading a version reads its bases by id and applies
// the deltas forward — one point read, which a live value follows by id.

/** Any executor: the pool or a transaction. */
export type VersionsDb =
  typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

/** What a version's state is built from: its own row, and its bases' rows. */
export interface StoredVersion {
  id: VersionId;
  bases: readonly VersionId[];
  snapshot: unknown;
}

/**
 * A version's state from its row and its bases' rows (any order, extra rows
 * ignored). A base missing throws: the version cannot be read.
 */
export function rebuildVersion(
  version: StoredVersion,
  baseRows: readonly StoredVersion[],
): unknown {
  if (version.bases.length === 0) return version.snapshot;
  const byId = new Map(baseRows.map((r) => [r.id, r]));
  const [keyframeId, ...deltaIds] = version.bases;
  const keyframe = byId.get(keyframeId!);
  if (keyframe === undefined || keyframe.bases.length !== 0)
    throw new Error(
      `history: version ${version.id} builds on ${keyframeId}, which is ${keyframe === undefined ? "gone" : "not stored whole"}`,
    );
  let state = keyframe.snapshot;
  for (const id of [...deltaIds, version.id]) {
    const row = id === version.id ? version : byId.get(id);
    if (row === undefined)
      throw new Error(
        `history: version ${version.id} builds on ${id}, which is gone`,
      );
    state = applySnapshotDelta(state, row.snapshot as SnapshotDelta);
  }
  return state;
}

async function readRows(
  dbx: VersionsDb,
  ids: readonly VersionId[],
): Promise<(StoredVersion & { createdAt: Date })[]> {
  if (ids.length === 0) return [];
  return dbx
    .select({
      id: _entityVersions.id,
      bases: _entityVersions.bases,
      snapshot: _entityVersions.snapshot,
      createdAt: _entityVersions.createdAt,
    })
    .from(_entityVersions)
    .where(inArray(_entityVersions.id, [...ids]));
}

/** A stored version's state: its snapshot, or its delta applied to its bases. */
export async function materializeVersion(
  dbx: VersionsDb,
  version: StoredVersion,
): Promise<unknown> {
  return rebuildVersion(version, await readRows(dbx, version.bases));
}

/** A version as the next one would build on it. */
export interface ChainTip {
  state: unknown;
  /** The `bases` of a delta on this version: its own, then itself. */
  basesOfNext: VersionId[];
  /** Stored bytes of the deltas from the keyframe to this version, and of the keyframe. */
  deltaBytes: number;
  keyframeBytes: number;
  keyframeCreatedAt: Date;
}

/** Version `id` read as the base of the next one. */
export async function readChainTip(
  dbx: VersionsDb,
  id: VersionId,
): Promise<ChainTip> {
  const [version] = await dbx
    .select({
      id: _entityVersions.id,
      bases: _entityVersions.bases,
      snapshot: _entityVersions.snapshot,
      createdAt: _entityVersions.createdAt,
    })
    .from(_entityVersions)
    .where(eq(_entityVersions.id, id));
  if (version === undefined)
    throw new Error(`history: version ${id} does not exist`);
  const bases = await readRows(dbx, version.bases);
  const state = rebuildVersion(version, bases);
  const chain = [...bases, version];
  const keyframe = chain.find((r) => r.bases.length === 0);
  if (keyframe === undefined)
    throw new Error(`history: version ${id}'s chain has no keyframe`);
  let deltaBytes = 0;
  for (const r of chain)
    if (r !== keyframe) deltaBytes += JSON.stringify(r.snapshot).length;
  return {
    state,
    basesOfNext: [...version.bases, version.id],
    deltaBytes,
    keyframeBytes: JSON.stringify(keyframe.snapshot).length,
    keyframeCreatedAt: keyframe.createdAt,
  };
}

/**
 * Serializes every write to one entity's chain (record, coalesce, rebase), so
 * a delta is never written on a base another writer is replacing.
 */
export async function lockEntityChain(
  tx: VersionsDb,
  sourceId: string,
  entityId: string,
): Promise<void> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext('history.chain'), hashtext(${`${sourceId}:${entityId}`}))`,
  );
}
