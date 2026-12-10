// ── Taking a host's snapshot ────────────────────────────────────────────────
//
// What a build runs ONCE per snapshot address (`web-artifacts`, through the
// host's `bin/browser-host.snapshot.ts`, in a fresh process): boot the host's
// own graph on a storage that keeps everything in memory and records every
// store write, let its boot fill it (a demo's seed), wait until it is settled,
// then take the database's data directory and every store's entries as one
// snapshot file (`./snapshot.ts`). The database opens from the initialized
// cluster the build hands over (initdb's output for this PGlite build), so a
// take never runs initdb.

import {
  assertStoreValue,
  declareHostStorage,
  refuseConnection,
  type BlobFree,
  type HostStoreOptions,
  type HostStorage,
  type HostStorageResource,
  type OnReadHostStore,
  type StoreBytes,
  type StoreOf,
  type StoredValue,
} from "./host-storage";
import { noBlobs } from "./blob-resolver";
import { encodeHostSnapshot, type EncodedHostSnapshot } from "./snapshot";

const TAKE_HOLDS_NO_REFS =
  "a snapshot take starts from an empty storage, so it holds no refs";

/**
 * Boot a host on a recording in-memory storage and return its whole state as
 * a snapshot file, with the blobs an on-read store's large bytes became
 * (`./snapshot.ts`) — the caller writes each beside the file, at
 * `snapshotBlobPath(hash)`. `boot` boots the graph (and fills it); `settled` is what it
 * waits for before the state is taken (the host's settled phase). Call once
 * per process: the storage is declared process-wide.
 */
export async function takeHostSnapshot(opts: {
  /** The migration hashes the booted graph's database applies. */
  migrations: readonly string[];
  /** An initialized, empty cluster's data directory: what the database opens from. */
  cluster: Blob;
  boot: () => Promise<{ settled: Promise<void> }>;
}): Promise<EncodedHostSnapshot> {
  const stores = new Map<string, Map<string, unknown>>();
  const bytesOnRead = new Set<string>();
  const resources: HostStorageResource[] = [];
  const storage: HostStorage = {
    kind: "memory",
    databaseDir: undefined,
    databaseStart: { from: "initialized", dataDir: opts.cluster },
    watchConnection: refuseConnection,
    store<V, B extends StoreBytes = "inline">(
      name: string,
      options: HostStoreOptions<V, B>,
      ..._blobFree: BlobFree<V>
    ): StoreOf<V, B> {
      let entries = stores.get(name);
      if (entries === undefined) stores.set(name, (entries = new Map()));
      if (options.bytes === "on-read") bytesOnRead.add(name);
      const recorded = entries;
      const store: OnReadHostStore<StoredValue<V, B>> = {
        loaded: new Map<string, StoredValue<V, B>>(),
        put: (key, value) => {
          assertStoreValue(value, `${name}[${key}]`);
          recorded.set(key, value);
        },
        delete: (key) => void recorded.delete(key),
        resolveBlob: noBlobs(TAKE_HOLDS_NO_REFS),
      };
      return store as StoreOf<V, B>;
    },
    adopt(resource) {
      resources.push(resource);
    },
  };
  declareHostStorage(storage);
  const host = await opts.boot();
  await host.settled;
  if (resources.length !== 1) {
    throw new Error(
      `[host-snapshot] expected the booted host to hand its storage one database, got ${resources.length}`,
    );
  }
  const takenAt = Date.now();
  const database = await resources[0]!.dump();
  return encodeHostSnapshot({
    takenAt,
    migrations: [...opts.migrations],
    database,
    bytesOnRead: [...bytesOnRead],
    stores: Object.fromEntries(
      [...stores].map(([name, entries]) => [name, [...entries]]),
    ),
  });
}

/**
 * Declare that this process — a build-time host that reads its booted state
 * and keeps none (the crawlable website's static snapshot) — keeps its state
 * in memory, its database opening from the initialized cluster the build
 * hands over, as a snapshot take's does (so it never runs initdb). Its stores
 * open empty and their writes go nowhere. Call once, before the graph boots.
 */
export function declareInitializedMemoryStorage(cluster: Blob): void {
  const noStore: OnReadHostStore<never> = {
    loaded: new Map<string, never>(),
    put: () => {},
    delete: () => {},
    resolveBlob: noBlobs(TAKE_HOLDS_NO_REFS),
  };
  declareHostStorage({
    kind: "memory",
    databaseDir: undefined,
    databaseStart: { from: "initialized", dataDir: cluster },
    watchConnection: refuseConnection,
    store: <V, B extends StoreBytes = "inline">() => noStore as StoreOf<V, B>,
    adopt: () => {},
  });
}
