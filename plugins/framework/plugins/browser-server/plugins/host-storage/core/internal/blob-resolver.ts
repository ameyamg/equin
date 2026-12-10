// ── Fetching a store's bytes the snapshot kept out of its file ───────────────
//
// An on-read store (`HostStoreOptions.bytes`) loaded from a snapshot holds a
// `SnapshotBlobRef` where large bytes were (`./snapshot.ts`). Its owner asks
// for them when something reads them (`HostStore.resolveBlob`): fetched once
// per hash however many entries or readers ask at once, checked against the
// ref (length, then sha256), and handed back — the owner writes them back
// into its store, so a persistent storage keeps them from then on. A failure
// is `SnapshotBlobUnavailableError`, never empty bytes; it is not kept, so a
// later read (back online) asks again.

import { SnapshotBlobUnavailableError } from "./errors";
import { sha256Hex, type SnapshotBlobRef } from "./snapshot";

/** Where a storage fetches its blobs from, or why it cannot. */
export type BlobSource =
  | { kind: "snapshot"; loadBlob: (hash: string) => Promise<Uint8Array> }
  | { kind: "none"; why: string };

/** A storage's `resolveBlob`: one fetch per hash, checked. */
export function createBlobResolver(
  source: () => BlobSource,
): (ref: SnapshotBlobRef) => Promise<Uint8Array> {
  const fetched = new Map<string, Promise<Uint8Array>>();
  const fetchChecked = async (
    hash: string,
    length: number,
  ): Promise<Uint8Array> => {
    const from = source();
    if (from.kind === "none")
      throw new SnapshotBlobUnavailableError(hash, from.why);
    let bytes: Uint8Array;
    let actual: string;
    try {
      bytes = await from.loadBlob(hash);
      actual = await sha256Hex(bytes);
    } catch (err) {
      throw new SnapshotBlobUnavailableError(
        hash,
        `fetching it failed (${err instanceof Error ? err.message : String(err)})`,
        err,
      );
    }
    if (bytes.byteLength !== length)
      throw new SnapshotBlobUnavailableError(
        hash,
        `the fetch answered ${bytes.byteLength} bytes, the snapshot recorded ${length}`,
      );
    if (actual !== hash)
      throw new SnapshotBlobUnavailableError(
        hash,
        `the fetch answered other bytes (sha256 ${actual.slice(0, 12)}…)`,
      );
    return bytes;
  };
  return (ref) => {
    const { hash, length } = ref.$hostSnapshotBlob;
    let pending = fetched.get(hash);
    if (pending === undefined) {
      pending = fetchChecked(hash, length);
      fetched.set(hash, pending);
      // A failure is not kept: a later read asks again. Handled here only to
      // drop it — the caller awaits the same promise and gets the error.
      // Fetched bytes are kept for the worker's life (bounded by the
      // snapshot's blobs), so another entry holding the same hash, read
      // later, is not fetched again.
      pending.catch(() => {
        fetched.delete(hash);
      });
    }
    return pending;
  };
}

/** The resolver of a storage that never holds a ref (a take, a memory storage, a test). */
export function noBlobs(
  why: string,
): (ref: SnapshotBlobRef) => Promise<Uint8Array> {
  return createBlobResolver(() => ({ kind: "none", why }));
}
