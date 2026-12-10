// ── Opening a browser host's storage ─────────────────────────────────────────
//
// `openHostStorage` is what a worker's entry point calls before it boots: it
// returns the storage to declare (`declareHostStorage`) plus its lifecycle —
// whether it is `fresh` (so the caller seeds it, or starts empty), `booted()`
// once the host is up on it, `close()` and `wipe()`.
//
// A persistent storage `<name>` is, in IndexedDB, laid out as `stored`'s
// `layout.ts` says (PGlite's data dir and the stores' database, holding the
// lifecycle record) — the leaf a page reads to know whether it is there.
//
// A storage may declare a starting SNAPSHOT (`./snapshot.ts`, built once by the
// build): a fresh storage then loads it — the database's data directory and
// every store's entries — instead of starting empty, each instant in it
// shifted to now. Whether stored data that started from an OLDER snapshot is
// thrown away for the new one (`whenOutdated: "reset"`) is the app's policy (a
// demo's data is throwaway; a local app's user data never is), so it is
// required wherever a snapshot is declared.
//
// The lifecycle record says what the data is:
// - `state: "seeding"` — a first boot is (or was) filling it. Found at open, the
//   boot that wrote it died mid-way (a closed tab), so the storage is wiped and
//   filled again: never half a seed.
// - `state: "ready"` — booted (and seeded, when its first boot seeded it).
// - `migrations` — the migration hashes of the code that last booted on it. One
//   this code does not know means newer code migrated the data: refused
//   (`StorageNewerThanCodeError`) before anything touches it — old code would
//   otherwise boot over the new schema (the runner only logs an applied hash it
//   has no file for) and rebuild its old derived views on it.
// - `snapshot` — the snapshot it started from. One taken LATER than this
//   code's means newer code put it there: refused the same way.
// - `owedShift` — stores loaded from the snapshot whose values are not shifted
//   to now yet: a store's owner says how its values move in time when it opens
//   it (`HostStoreOptions.shiftTime`), and one not opened on that boot owes it
//   until it is.
//
// A persistent storage needs ONE owner (`ownership.ts`: an exclusive Web
// Lock). Where the worker has no Web Locks (`webLocks()` unsupported — iOS
// Lockdown Mode, some in-app webviews; equin.ai's demo on Safari,
// report-1795088221-b1uksj) no owner can be established, and two workers
// writing one IndexedDB PGlite would corrupt it. So such a storage opens IN
// MEMORY (`openInMemory`), filled from its snapshot as a fresh one would be:
// the host serves, and what the visitor does is lost with the worker — the
// limit, said in the boot report (`HostBoot.memoryOnly`, which the page shows
// the visitor) and the worker's console.
//
// The same holds where the browser will not OPEN the storage's IndexedDB
// databases (`StorageUnavailableError`: WebKit's `UnknownError` "Unable to
// open database file on disk" on iOS Safari, report-1795766338-jy60yr — its
// backing store failing to open the database's SQLite file; a full or evicted
// origin; storage refused). Both databases are opened (PGlite's probed) before
// anything is read or written, so a refusal there leaves nothing half done,
// and the storage opens in memory, as without Web Locks. Opening it again in
// this page would hit the same refusal: what fails is the browser's storage
// for this site, not this code or its data.

import { wallNow } from "@plugins/packages/plugins/deadline/core";
import { webLocks } from "@plugins/primitives/plugins/dom/plugins/web-locks/core";
import {
  ENTRIES_STORE,
  LIFECYCLE_KEY,
  META_STORE,
  deleteStorageDatabases,
  pgliteDbName,
  storagePrefix,
  storesDbName,
  type Lifecycle,
} from "@plugins/framework/plugins/browser-server/plugins/host-storage/plugins/stored/core";
import {
  reportDataProgress,
  type HostMemoryOnly,
} from "@plugins/framework/plugins/browser-server/core";
import {
  idbConnect,
  idbDone,
  idbProbeOpen,
  idbRequest,
  watchConnection,
} from "./idb";
import {
  BootInterruptedError,
  StorageNewerThanCodeError,
  StorageUnavailableError,
  type ConnectionClosedByBrowserError,
} from "./errors";
import type {
  DatabaseStart,
  HostStoreOptions,
  HostStorage,
  HostStorageResource,
  BlobFree,
  OnReadHostStore,
  StoreBytes,
  StoreOf,
  StoredValue,
} from "./host-storage";
import { createBlobResolver } from "./blob-resolver";
import {
  assertStoreValue,
  memoryHostStorage,
  refuseConnection,
} from "./host-storage";
import {
  acquireOwnership,
  type OwnerIdentity,
  type Ownership,
  type YieldReason,
} from "./ownership";
import {
  decodeHostSnapshot,
  type HostSnapshot,
  type HostSnapshotRef,
} from "./snapshot";

/**
 * A storage's starting snapshot, and what happens to stored data that started
 * from an older one.
 */
export interface HostStorageStart {
  snapshot: HostSnapshotRef;
  /**
   * Stored data from an older snapshot (or from before the storage had one):
   * `reset` — wipe it and load this one (a demo: its data is throwaway);
   * `keep` — keep it (a user's own data, never reset).
   */
  whenOutdated: "reset" | "keep";
}

/** Where an opened storage's data comes from. */
export type HostStorageOrigin =
  /** What an earlier boot left. */
  | { kind: "stored" }
  /** Nothing: no snapshot declared and nothing stored. */
  | { kind: "empty" }
  /** The declared snapshot, loaded now — `replacedOutdated` when it wiped data from an older one. */
  | { kind: "snapshot"; replacedOutdated: boolean };

export type HostStorageSpec =
  /** Lost with the worker: every open is fresh. */
  | { kind: "memory" }
  | {
      kind: "persistent";
      /** Names the storage: one per app the browser keeps (`demo-workspace`). */
      name: string;
      /** Every migration hash this code's bundle carries. */
      migrations: readonly string[];
      /** The snapshot a fresh storage starts from; absent, it starts empty. */
      start?: HostStorageStart;
      /** Which code this worker runs, and the SharedWorker name it serves under (`ownership.ts`). */
      identity: OwnerIdentity;
      /**
       * Another build — or, without SharedWorker, another tab — claimed the
       * storage from this worker (`why`): end serving — tell the tabs, answer
       * nothing more. The storage closes once it resolves.
       */
      onSuperseded: (why: YieldReason) => Promise<void>;
    };

/** An open storage, as its worker's entry point holds it. */
export interface OpenedHostStorage extends HostStorage {
  /** Where its data comes from on this boot. */
  readonly origin: HostStorageOrigin;
  /**
   * A persistent storage served from memory for this visit only, and why
   * (no Web Locks; the browser would not open its IndexedDB). `null`: kept as
   * asked — persistent, or a memory storage by the spec.
   */
  readonly memoryOnly: HostMemoryOnly | null;
  /**
   * A database of the storage that its lifecycle record did not account for,
   * found at open and deleted before the storage was filled (`openPersistent`):
   * the browser kept PGlite's data while the stores' database, the record in
   * it, was gone. `null`: none — the usual case.
   */
  readonly leftover: { database: string } | null;
  /**
   * Resolves once the browser took away one of the storage's IndexedDB
   * connections (`idb.ts`'s `watchConnection`: the stores', or one handed
   * to `watchConnection` — PGlite's): nothing more it writes can be kept,
   * so whoever serves on it ends (`serve.ts`), and a fresh worker opens the
   * storage again. Never resolves for a storage kept in memory.
   */
  readonly lost: Promise<ConnectionClosedByBrowserError>;
  /** What `lost` resolved with, read synchronously: `null` while every connection holds. */
  readonly lostError: ConnectionClosedByBrowserError | null;
  /** The host booted on it (and, when fresh, filled it): record it as ready. */
  booted(): Promise<void>;
  /** Flush and close it, and everything it adopted; nothing writes after. */
  close(): Promise<void>;
  /** Close it, then delete everything it holds. */
  wipe(): Promise<void>;
}

/** The `lost` of a storage that holds no IndexedDB connection. */
const NEVER_LOST = new Promise<ConnectionClosedByBrowserError>(() => {});

export async function openHostStorage(
  spec: HostStorageSpec,
): Promise<OpenedHostStorage> {
  if (spec.kind === "memory") {
    return {
      ...memoryHostStorage(),
      origin: { kind: "empty" },
      memoryOnly: null,
      leftover: null,
      lost: NEVER_LOST,
      lostError: null,
      booted: () => Promise.resolve(),
      close: () => Promise.resolve(),
      wipe: () => Promise.resolve(),
    };
  }
  const lockHere = webLocks();
  if (lockHere.kind === "unsupported")
    return openInMemory(spec, { why: "no-web-locks" });
  let opened: OpenedHostStorage | null = null;
  const ownership = await acquireOwnership({
    locks: lockHere.locks,
    name: spec.name,
    migrations: spec.migrations,
    snapshotTakenAt: spec.start?.snapshot.takenAt,
    identity: spec.identity,
    // Claims are answered only once the storage booted (`booted()`), so it is
    // open by then.
    onSuperseded: async (why) => {
      if (opened === null) {
        throw new Error(
          `[host-storage] ${spec.name}: superseded before it opened`,
        );
      }
      await spec.onSuperseded(why);
      await opened.close();
    },
  });
  try {
    opened = await openPersistent(
      spec.name,
      spec.migrations,
      spec.start,
      ownership,
    );
    return opened;
  } catch (err) {
    ownership.release();
    // The refusal comes only from an open: before anything was written, or
    // after a wipe deleted it all (`wipeStored`'s reopen). Either way no
    // stored data is half done: the visit runs in memory, said so to the page.
    if (err instanceof StorageUnavailableError) {
      return openInMemory(spec, {
        why: "storage-unavailable",
        error: err.refusal,
      });
    }
    throw err;
  }
}

async function openPersistent(
  name: string,
  migrations: readonly string[],
  start: HostStorageStart | undefined,
  ownership: Ownership,
): Promise<OpenedHostStorage> {
  const prefix = storagePrefix(name);
  const storesName = storesDbName(name);
  // PGlite opens its database only inside the boot, where a refusal could no
  // longer fall back to memory: asked first, before anything is opened. Whether
  // it is there is the one fact about it the lifecycle record must agree with.
  const pgliteDb = pgliteDbName(name);
  const pgliteStored = await idbProbeOpen(pgliteDb);
  let leftover: { database: string } | null = null;
  // The first connection the browser takes away, whichever it is.
  let lostError: ConnectionClosedByBrowserError | null = null;
  let resolveLost!: (err: ConnectionClosedByBrowserError) => void;
  const lost = new Promise<ConnectionClosedByBrowserError>(
    (resolve) => (resolveLost = resolve),
  );
  const onLost = (err: ConnectionClosedByBrowserError): void => {
    lostError ??= err;
    resolveLost(err);
  };
  let db = await idbConnect(storesName, [ENTRIES_STORE, META_STORE], onLost);

  const readLifecycle = async (): Promise<Lifecycle | undefined> =>
    (await idbRequest(
      db.transaction(META_STORE).objectStore(META_STORE).get(LIFECYCLE_KEY),
    )) as Lifecycle | undefined;

  const wipeStored = async (): Promise<void> => {
    db.close();
    await deleteStorageDatabases(name);
    db = await idbConnect(storesName, [ENTRIES_STORE, META_STORE], onLost);
  };
  const loadSnapshot = (ref: HostSnapshotRef): Promise<HostSnapshot> =>
    loadCheckedSnapshot(name, migrations, ref);

  // The record as it is now; every write of it writes this whole, and moves
  // `current` before it awaits, so a later write always starts from it.
  let current!: Lifecycle;
  const writeLifecycle = async (next: Lifecycle): Promise<void> => {
    current = next;
    const tx = db.transaction(META_STORE, "readwrite");
    tx.objectStore(META_STORE).put(next, LIFECYCLE_KEY);
    await idbDone(tx);
  };

  // Every store's entries: the stores are a working copy in memory.
  const loaded = new Map<string, Map<string, unknown>>();
  let databaseStart: DatabaseStart = { from: "stored-or-empty" };
  let origin: HostStorageOrigin;
  try {
    let lifecycle = await readLifecycle();
    // Whether anything recorded the storage at open — the wipes below clear
    // `lifecycle` after deleting what it recorded.
    const recorded = lifecycle !== undefined;
    // Data from an older snapshot, which this app's policy replaces: what
    // its migrations were does not matter (it is thrown away), only that it
    // is older — so a migration since squashed away cannot strand it.
    const replaceable =
      lifecycle !== undefined &&
      start?.whenOutdated === "reset" &&
      lifecycle.state === "ready" &&
      lifecycle.snapshot?.version !== start.snapshot.version &&
      (lifecycle.snapshot === undefined ||
        lifecycle.snapshot.takenAt < start.snapshot.takenAt);
    if (lifecycle !== undefined && !replaceable) {
      const unknown = lifecycle.migrations.filter(
        (m) => !migrations.includes(m),
      );
      if (unknown.length > 0) {
        throw new StorageNewerThanCodeError(
          `its stored data has ${unknown.length} migration${unknown.length === 1 ? "" : "s"} this code does not know`,
        );
      }
      const stored = lifecycle.snapshot;
      if (
        start !== undefined &&
        stored !== undefined &&
        stored.takenAt > start.snapshot.takenAt
      ) {
        throw new StorageNewerThanCodeError(
          "its stored data started from a newer snapshot than this code's",
        );
      }
    }
    if (lifecycle?.state === "seeding") {
      // A first boot died mid-way: start over rather than keep half a seed.
      console.warn(
        `[host-storage] ${name}: its first boot did not finish — wiping it and starting again`,
      );
      await wipeStored();
      lifecycle = undefined;
    }
    // Loaded BEFORE anything stored is wiped for it: a snapshot that cannot
    // be fetched (offline) or does not fit this code leaves the stored data
    // as it was, and the boot fails loudly.
    const snapshot =
      start !== undefined && (lifecycle === undefined || replaceable)
        ? await loadSnapshot(start.snapshot)
        : null;
    if (replaceable) {
      console.info(
        `[host-storage] ${name}: its data started from ${lifecycle!.snapshot === undefined ? "no snapshot" : `snapshot ${lifecycle!.snapshot.version.slice(0, 12)}`} — replacing it with ${start!.snapshot.version.slice(0, 12)}`,
      );
      await wipeStored();
      lifecycle = undefined;
    }
    if (!recorded && pgliteStored === "present") {
      // No record, yet PGlite's database is there: the record is the one fact
      // that says what the rest is, so what it does not account for is a
      // leftover — never data to boot on, and never a data dir a snapshot can
      // be loaded into (PGlite refuses: "Database already exists, cannot load
      // from tarball", report-1796222117-lqruoe). Our writes are ordered so
      // this never stays behind (the record is written before PGlite's first
      // write and deleted after it); the browser can still leave it — lose
      // the stores' database alone, or keep one database's commits and not
      // the other's. Deleted with the rest (after the snapshot loaded, as
      // outdated data is), and the storage starts fresh.
      console.warn(
        `[host-storage] ${name}: ${pgliteDb} is stored but nothing records it — deleting it and starting fresh`,
      );
      leftover = { database: pgliteDb };
      await wipeStored();
    }
    origin =
      lifecycle !== undefined
        ? { kind: "stored" }
        : snapshot === null
          ? { kind: "empty" }
          : { kind: "snapshot", replacedOutdated: replaceable };
    current = lifecycle ?? { state: "seeding", migrations: [...migrations] };

    if (snapshot !== null) {
      const shiftMs = wallNow("human-time") - snapshot.takenAt;
      const owedShift: Record<string, number> = {};
      // The record, marked `seeding`, and the entries, in one transaction: a
      // tab closed before `booted()` leaves `seeding`, wiped next open.
      const tx = db.transaction([ENTRIES_STORE, META_STORE], "readwrite");
      const entries = tx.objectStore(ENTRIES_STORE);
      for (const [storeName, values] of Object.entries(snapshot.stores)) {
        owedShift[storeName] = shiftMs;
        const map = new Map<string, unknown>();
        for (const [key, value] of values) {
          map.set(key, value);
          entries.put(value, [storeName, key]);
        }
        loaded.set(storeName, map);
      }
      current = {
        state: "seeding",
        migrations: [...migrations],
        snapshot: {
          version: start!.snapshot.version,
          takenAt: start!.snapshot.takenAt,
        },
        owedShift,
      };
      tx.objectStore(META_STORE).put(current, LIFECYCLE_KEY);
      await idbDone(tx);
      databaseStart = { from: "snapshot", dataDir: snapshot.database, shiftMs };
    } else {
      if (origin.kind === "empty") await writeLifecycle(current);
      const tx = db.transaction(ENTRIES_STORE);
      const store = tx.objectStore(ENTRIES_STORE);
      const [keys, values] = await Promise.all([
        idbRequest(store.getAllKeys()),
        idbRequest(store.getAll()),
      ]);
      keys.forEach((k, i) => {
        const [storeName, key] = k as [string, string];
        let map = loaded.get(storeName);
        if (map === undefined) loaded.set(storeName, (map = new Map()));
        map.set(key, values[i]);
      });
    }
  } catch (err) {
    // Nothing holds the stores' connection after a failed open: a later wipe
    // or open of it would be blocked by this one.
    db.close();
    // Failed because the browser took a connection away (a request in
    // flight then fails `AbortError`, which says nothing of why): the open
    // was interrupted, not broken — the page starts a fresh worker.
    if (lostError !== null) throw new BootInterruptedError(err, lostError);
    throw err;
  }

  let closed = false;
  const pending = new Set<Promise<void>>();
  const write = (
    apply: (s: IDBObjectStore, meta: IDBObjectStore | null) => void,
    opts: { meta?: boolean } = {},
  ): void => {
    if (closed) {
      throw new Error(
        `[host-storage] ${name}: a write after the storage closed — this worker no longer owns it`,
      );
    }
    const tx = db.transaction(
      opts.meta === true ? [ENTRIES_STORE, META_STORE] : ENTRIES_STORE,
      "readwrite",
    );
    apply(
      tx.objectStore(ENTRIES_STORE),
      opts.meta === true ? tx.objectStore(META_STORE) : null,
    );
    const done = idbDone(tx);
    pending.add(done);
    void done
      .finally(() => pending.delete(done))
      .catch((err: unknown) => {
        // A write the browser cut short by taking the connection away is
        // the loss's (handled: the host ends, the page reports it once),
        // not a write failure of this code.
        if (lostError !== null) {
          console.warn(
            `[host-storage] ${name}: a write in flight when the browser took the storage away did not land`,
            err,
          );
          return;
        }
        writeFailure ??= err;
        console.error(`[host-storage] ${name}: a write failed`, err);
        throw err;
      });
  };
  /** Every write so far settled; throws the first that failed. */
  let writeFailure: unknown = null;
  const flushWrites = async (): Promise<void> => {
    await Promise.allSettled([...pending]);
    if (writeFailure !== null) throw writeFailure;
  };

  const stores = new Map<string, OnReadHostStore<unknown>>();
  const resources: HostStorageResource[] = [];
  // An on-read store's refs name blobs beside the snapshot the data started
  // from: only this code's own snapshot is fetchable from here.
  const resolveBlob = createBlobResolver(() => {
    if (start === undefined)
      return {
        kind: "none",
        why: `storage ${name} declares no snapshot to fetch them from`,
      };
    const from = current.snapshot?.version;
    if (from !== start.snapshot.version)
      return {
        kind: "none",
        why: `storage ${name}'s data started from ${from === undefined ? "no snapshot" : `snapshot ${from.slice(0, 12)}`}, and this code ships ${start.snapshot.version.slice(0, 12)}`,
      };
    return { kind: "snapshot", loadBlob: (h) => start.snapshot.loadBlob(h) };
  });

  /**
   * Close everything adopted, settle the writes and close the stores, keeping
   * the lock: whoever waits on it must not open what is still being closed (or
   * deleted). Memoized, so a second close waits on the first.
   */
  let closing: Promise<void> | null = null;
  const closeKeepingLock = (): Promise<void> =>
    (closing ??= (async () => {
      // No claim is answered from here: a claimant waits for the lock.
      ownership.closing();
      closed = true;
      try {
        // What the storage adopted writes to IndexedDB: once the browser
        // took a connection away, a flush can only fail (or, in Chromium,
        // wait on requests it will never answer) — what was last kept is
        // what the next worker opens. Released with the worker instead.
        if (lostError === null) {
          for (const r of resources) await r.close();
        } else {
          console.warn(
            `[host-storage] ${name}: closing without flushing what it adopted — ${lostError.message}`,
          );
        }
      } finally {
        await Promise.allSettled([...pending]);
        db.close();
      }
    })());
  const close = async (): Promise<void> => {
    try {
      await closeKeepingLock();
    } finally {
      ownership.release();
    }
    if (writeFailure !== null) throw writeFailure;
  };

  return {
    kind: "persistent",
    databaseDir: `idb://${prefix}db`,
    databaseStart,
    origin,
    memoryOnly: null,
    leftover,
    lost,
    get lostError() {
      return lostError;
    },
    watchConnection: (connection, connectionName) =>
      watchConnection(connection, connectionName, onLost),
    store<V, B extends StoreBytes = "inline">(
      storeName: string,
      options: HostStoreOptions<V, B>,
      ..._blobFree: BlobFree<V>
    ): StoreOf<V, B> {
      type S = StoredValue<V, B>;
      let store = stores.get(storeName);
      if (store === undefined) {
        let values = (loaded.get(storeName) ?? new Map()) as Map<string, S>;
        const owed = current.owedShift?.[storeName];
        if (owed !== undefined) {
          // Loaded from the snapshot, not shifted yet: shift now, and record
          // it paid in the same transaction as the shifted values.
          values = new Map(
            [...values].map(([k, v]) => [k, options.shiftTime(v, owed)]),
          );
          const { [storeName]: _paid, ...stillOwed } = current.owedShift!;
          const next: Lifecycle = { ...current, owedShift: stillOwed };
          write(
            (s, meta) => {
              for (const [k, v] of values) s.put(v, [storeName, k]);
              meta!.put(next, LIFECYCLE_KEY);
            },
            { meta: true },
          );
          current = next;
        }
        store = {
          loaded: values,
          put: (key, value) => {
            assertStoreValue(value, `${storeName}[${key}]`);
            write((s) => s.put(value, [storeName, key]));
          },
          delete: (key) => write((s) => s.delete([storeName, key])),
          resolveBlob,
        };
        stores.set(storeName, store);
      }
      return store as StoreOf<V, B>;
    },
    adopt(resource) {
      resources.push(resource);
    },
    async booted() {
      // Durable first, then recorded: a tab closed before this point leaves
      // `seeding`, and the next open starts over.
      for (const r of resources) await r.flush();
      await flushWrites();
      await writeLifecycle({
        ...current,
        state: "ready",
        migrations: [...migrations],
      });
      // Serving now: another build's claim may take it over from here on.
      ownership.answerClaims();
    },
    close,
    async wipe() {
      ownership.closing();
      try {
        // Marked first: a wipe cut short (the tab closed) is a dead first
        // boot to the next open, which wipes again — never a `ready` record
        // over a deleted database.
        await writeLifecycle({ ...current, state: "seeding" });
        await closeKeepingLock();
        await deleteStorageDatabases(name);
      } finally {
        ownership.release();
      }
    },
  };
}

/** The snapshot `ref` names, loaded and checked against this code's migrations. */
async function loadCheckedSnapshot(
  name: string,
  migrations: readonly string[],
  ref: HostSnapshotRef,
): Promise<HostSnapshot> {
  // The pages waiting for the host see the download as it arrives.
  const snapshot = decodeHostSnapshot(await ref.load(reportDataProgress));
  const unknown = snapshot.migrations.filter((m) => !migrations.includes(m));
  const missing = migrations.filter((m) => !snapshot.migrations.includes(m));
  if (unknown.length > 0 || missing.length > 0) {
    throw new Error(
      `[host-storage] ${name}: snapshot ${ref.version.slice(0, 12)} was built at other migrations than this code's (${missing.length} missing, ${unknown.length} unknown) — the build ships a snapshot built at its own migrations, so this is a build bug`,
    );
  }
  return snapshot;
}

/**
 * A persistent storage this worker cannot keep (`memoryOnly`: it has no Web
 * Locks, so nothing can make it the one owner of the stored data; or the
 * browser would not open its IndexedDB): it touches none of the stored data
 * and serves from memory, filled from the snapshot `start` names (empty without one),
 * its times shifted to now as a fresh storage's are. Lost with the worker;
 * a Reset just ends it (the next worker starts from the snapshot again), and
 * another build or tab never claims it (there is nothing to hand over).
 */
async function openInMemory(
  spec: Extract<HostStorageSpec, { kind: "persistent" }>,
  memoryOnly: HostMemoryOnly,
): Promise<OpenedHostStorage> {
  console.warn(
    `[host-storage] ${spec.name}: ${
      memoryOnly.why === "no-web-locks"
        ? "this worker has no Web Locks, so nothing can keep another worker off its stored data"
        : `the browser would not open its IndexedDB storage (${memoryOnly.error})`
    } — it keeps its data in memory for this visit instead (lost on reload)`,
  );
  const snapshot =
    spec.start === undefined
      ? null
      : await loadCheckedSnapshot(
          spec.name,
          spec.migrations,
          spec.start.snapshot,
        );
  const shiftMs =
    snapshot === null ? 0 : wallNow("human-time") - snapshot.takenAt;
  const stores = new Map<string, OnReadHostStore<unknown>>();
  const resources: HostStorageResource[] = [];
  const start = spec.start;
  const resolveBlob = createBlobResolver(() =>
    start === undefined
      ? {
          kind: "none",
          why: `storage ${spec.name} declares no snapshot to fetch them from`,
        }
      : { kind: "snapshot", loadBlob: (h) => start.snapshot.loadBlob(h) },
  );
  const close = async (): Promise<void> => {
    for (const r of resources.splice(0)) await r.close();
  };
  return {
    kind: "memory",
    databaseDir: undefined,
    databaseStart:
      snapshot === null
        ? { from: "stored-or-empty" }
        : { from: "snapshot", dataDir: snapshot.database, shiftMs },
    origin:
      snapshot === null
        ? { kind: "empty" }
        : { kind: "snapshot", replacedOutdated: false },
    memoryOnly,
    leftover: null,
    lost: NEVER_LOST,
    lostError: null,
    watchConnection: refuseConnection,
    store<V, B extends StoreBytes = "inline">(
      storeName: string,
      options: HostStoreOptions<V, B>,
      ..._blobFree: BlobFree<V>
    ): StoreOf<V, B> {
      type S = StoredValue<V, B>;
      let store = stores.get(storeName);
      if (store === undefined) {
        const entries = (snapshot?.stores[storeName] ?? []) as Array<
          [string, S]
        >;
        store = {
          loaded: new Map(
            entries.map(([k, v]) => [k, options.shiftTime(v, shiftMs)]),
          ),
          // Checked as a persistent store checks them, kept nowhere.
          put: (key, value) => assertStoreValue(value, `${storeName}[${key}]`),
          delete() {},
          resolveBlob,
        };
        stores.set(storeName, store);
      }
      return store as StoreOf<V, B>;
    },
    adopt(resource) {
      resources.push(resource);
    },
    booted: () => Promise.resolve(),
    close,
    wipe: close,
  };
}
