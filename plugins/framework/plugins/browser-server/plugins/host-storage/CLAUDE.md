# host-storage

Where a browser host keeps its state, and what happens to it across reloads,
tabs and new builds. Design: the wiki page "Design: a browser host's data kept
in browser storage" (under the track "apps running in the browser").

```ts
// a host's worker entry (bin/browser-host.ts)
serveBrowserHost({
  scope: self as unknown as WorkerScope,
  storage: {
    kind: "persistent", name: "demo-workspace", migrations: bundledMigrations().map((m) => m.hash),
    start: { snapshot, whenOutdated: "reset" }, // `snapshot` from `@browser-host-snapshot/<host>`
  },
  async boot(storage) {
    const host = await bootBrowserHost({ entries, onUnmatched });
    return { server: runtimeBrowserServer(host), keys: new Set(host.keys), boot: host.boot };
  },
});
```

- **The storage is the host's option; where its data starts is the app's policy.**
  `{ kind: "memory" }` is lost with the worker (tests, an ephemeral host);
  `{ kind: "persistent", name }` is IndexedDB: `/pglite/equin-host--<name>--db`
  (PGlite's `idb://equin-host--<name>--db` data dir — IDBFS names its
  database by the mount point, `/pglite/<dir>`) and `equin-host--<name>--stores` (the host
  stores' entries, keyed [store, key], plus the lifecycle record). A local app
  starts empty; a demo declares a starting snapshot (`start`, below).
- **A starting snapshot** (`core/internal/snapshot.ts`): the database's data
  directory (PGlite's `dumpDataDir`) and every store's entries in one file
  (an on-read store's large bytes as blobs beside it, below),
  taken ONCE by the build (`takeHostSnapshot`, run by the host's
  `bin/browser-host.snapshot.ts` through web-artifacts' `host-snapshots.ts`,
  whose address covers everything that can change its bytes — every module
  the take can run, derived from the script's import graph (the whole server
  graph the seed boots, this plugin's codec included), the bundled migrations
  and config, the host's own data files, the npm resolutions and the Bun
  version). The take's database opens from the initialized PGlite cluster
  the build hands it (`takeHostSnapshot`'s `cluster`, `databaseStart:
  { from: "initialized" }`: initdb's output, no app state), so a take never
  runs initdb. A fresh storage
  loads it instead of starting empty (`origin: { kind: "snapshot" }`), and its
  times move to now: the database's timestamp columns are shifted by the
  driver before anything reads them, each store's values by its owner's
  required `shiftTime` (`store(name, { shiftTime })`; a store not opened on
  that boot owes the shift, recorded in the lifecycle record, until it is).
  Its migrations must equal this bundle's, or the boot fails loudly.
  `whenOutdated` is the app's: `reset` (a demo) replaces stored data from an
  older snapshot — or from before it had one — with this one (`origin.
  replacedOutdated`; the page is not told — an update just starts on the
  fresh data) — whatever
  migrations it was stored at, since it is thrown away — and the new snapshot
  is loaded and checked BEFORE anything is wiped for it (offline, the stored
  data stays); `keep` (a user's data) never does. Data from a NEWER snapshot
  is refused, like data from newer migrations, and a claim from a worker with
  an older snapshot is refused by the holder.
- **A store of files ships its bytes on read** (`store(name, { bytes:
  "on-read", shiftTime })`, `core/internal/snapshot.ts` format 3): the take
  writes each of that store's byte values of at least
  `SNAPSHOT_BLOB_MIN_BYTES` (16 KB) out of the file, as a blob named by its
  sha256 (each distinct hash once: duplicates ship once), and the value as a
  `SnapshotBlobRef` (`{ $hostSnapshotBlob: { hash, length } }`). The build
  writes the blobs beside `snapshot.bin` (`snapshotBlobPath`:
  `blobs/<hash>.bin`, precompressed where that saves ≥ 5 %) and the generated
  module's `loadBlob(hash)` fetches one. An on-read store is an
  `OnReadHostStore<WithBlobRefs<V>>`: every `Uint8Array` in its values may be
  a ref, so tsc refuses an owner reading bytes without handling it, and
  `storedByteLength` sizes either (a listing or a stat never fetches). Its
  `resolveBlob(ref)` fetches the bytes the first time any reader asks for
  that hash (concurrent asks share one fetch, kept for the worker's life),
  checks length and sha256, and answers them; the owner puts them back in
  place of the ref (so a persistent storage keeps them). A fetch that fails,
  or answers other bytes, or a storage whose data started from another
  snapshot than this code ships (only a `keep` storage can), rejects
  `SnapshotBlobUnavailableError` — never empty bytes — and is not kept, so a
  later read asks again. The owners: `infra/attachments/memory-blobs` and
  `infra/paths/data-files/memory`. Small values stay inline (a request per
  tiny value costs more than it saves), and a store not declared on-read
  (config, transcripts, icon symbols) ships whole as before.
- **Declared at the entry, read lazily** (`declareHostStorage` /
  `hostStorage()`), like the runtime namespace: the providers read it on first
  use, never at module evaluation; reading it undeclared throws. A test that
  boots a graph declares `memoryHostStorage()` (one stateless instance).
- **What persists**: the database (`database/pglite`, `relaxedDurability`,
  flushed before anything is recorded durable, and when the host retires) and the four in-memory host
  stores, each a working copy in memory written through to `store(name)`:
  `config` (`config_v2/browser-store`), `transcripts`
  (`conversations/transcript-source/memory`), `attachment-blobs`
  (`infra/attachments/memory-blobs`), `data-files`
  (`infra/paths/data-files/memory`). A store value is plain data and bytes
  (`Uint8Array`), never a `Blob` (`BlobFree` at compile time,
  `assertStoreValue` on every `put` and in the snapshot codec): WebKit's
  IndexedDB refuses to store a Blob from a worker ("Error preparing Blob/File
  data to be stored in object store"). The in-process job queue
  persists in the database itself (`infra/jobs/in-process`: its rows are
  written in the enqueuing transaction). NOT persisted: the log sink (ring
  only).
- **Lifecycle record** `{ state, migrations, snapshot?, owedShift? }`: `seeding` found at open = a
  first boot died mid-way → wiped and started again (never half a seed);
  `migrations` holding a hash this bundle lacks = newer code migrated the data
  → `StorageNewerThanCodeError` (a `HostRefusedError`: the page shows "reload"),
  before anything touches it. `booted()` flushes everything adopted, then
  records `ready` with this bundle's migrations.
- **Migrations over stored data** need nothing here: the runner is ledger-based
  and applies the pending files in one transaction (a failure leaves the data
  untouched). Proven on a reopened on-disk PGlite by
  `database/pglite`'s `stored-data.test.ts`.
- **One owner; tabs join it, never take it** (`ownership.ts`): the exclusive
  Web Lock `equin-host:<name>`, held while open. A worker that finds it held
  claims it over a BroadcastChannel, saying which code it runs (migrations,
  snapshot, its script URL — the build) and its SharedWorker name. The holder
  answers by cause (`answerClaim`, pure): older code → refuse (the claimant
  fails `StorageNewerThanCodeError`, `{ kind: "outdated" }`); the same build,
  both SharedWorkers — another tab whose worker got another generation's name
  — → `join` at once (the claimant fails `{ kind: "join", worker }` and its
  pages connect to the holder); another build → yield once serving, its tabs
  told `updated`; dedicated workers (no SharedWorker) → yield, `unshared`.
  No timeout: the claimant waits on the lock itself. Design:
  `research/2026-11-11-framework-demo-tabs-join-never-take.md`.
- **No Web Locks in the worker → in memory** (`open.ts`'s `openInMemory`).
  Where `webLocks()` (`primitives/dom/web-locks`) is unsupported — iOS
  Lockdown Mode, some in-app webviews (report-1795088221-b1uksj: Safari's
  demo worker died on `navigator.locks.request`) — no owner can be
  established, and two workers writing one IndexedDB PGlite would corrupt it.
  So a persistent storage opens in memory instead, filled from its snapshot
  as a fresh one would be: the host serves, nothing it writes outlives the
  worker, and no stored data is touched. The boot report says so: `data`
  (`snapshot, in memory (no Web Locks in this worker)`) and `memoryOnly`
  (`{ why: "no-web-locks" }`), which the page shows the visitor
  (`demo/scope`'s `DemoMemoryOnlyNotice`).
- **The browser will not open IndexedDB → in memory too.** WebKit answers
  an open with `UnknownError` "Unable to open database file on disk" when its
  backing store cannot open the database's SQLite file (iOS Safari,
  report-1795766338-jy60yr); a full or evicted origin answers
  `QuotaExceededError`, refused storage `SecurityError` (`indexed-db-failure`'s
  `unavailable`). `idb.ts` names such an OPEN `StorageUnavailableError`;
  `openPersistent` probes PGlite's database (`idbProbeOpen`: never creating
  or upgrading it) before it opens the stores', so both are asked before
  anything is read or written — PGlite itself opens only inside the boot,
  where a refusal could no longer fall back. Refused, the lock is released
  and the storage opens in memory from its snapshot (`memoryOnly: { why:
  "storage-unavailable", error }`). Not retried: a fresh worker in the same
  page meets the same storage. `serveBrowserHost` forwards it once per worker
  as a server error (`HostStorageUnavailable`), which the page files
  (`reports/crash`), so the visits it costs stay counted. A refusal later
  (a transaction, not an open) stays the error it is.
- **A database the record does not account for is a leftover.** The
  lifecycle record lives in the stores' database; our writes are ordered so
  PGlite's database never stays without it (the record is written before
  PGlite's first write and deleted after it). The browser can still leave
  one without the other (two databases, two commits): an iOS Safari visitor
  had PGlite's database and no record, so the open read the storage as fresh and PGlite refused to load the snapshot over the data dir it found
  ("Database already exists, cannot load from tarball",
  report-1796222117-lqruoe). So `openPersistent` reads the probe's answer
  (`idbProbeOpen`: `present` / `absent`) against the record: no record and
  PGlite's database present → once the snapshot loaded, everything of the
  storage is deleted and it starts fresh (`OpenedHostStorage.leftover`), said in the boot report's
  `data` and forwarded once per worker as a server error
  (`HostStorageLeftover`), so how often browsers do this stays counted.
  Proven in Chromium by `apps/website/landing/screenshot`'s
  `e2e/leftover-database.ts`.
- **Several tabs** share one SharedWorker per build (the page's
  `startShared(name)`; `serveBrowserHost` accepts every connection). A tab that
  goes away is noticed through the Web Lock its page holds for its end
  (`browser-server`'s `hello`).
- **End of life** (a SharedWorker host): the worker outlives its last tab
  (`extendedLifetime`), then retires — every request it was answering
  settled, `close()` (PGlite flushed and closed, every store write settled,
  the lock released), then the worker closes (`serveHost`'s `retire`, under
  `browser-server`'s retire lock, so no page connects to it meanwhile: a page
  moves to the next name). A write the tab made just before it closed or
  reloaded is kept. From the start of a close, as of a wipe, the holder
  answers no claim (`ownership.closing()`): the next worker waits on the lock
  and opens what this one wrote.
- **Reset** (`ToHost` `reset`): `wipe()` — close, then delete every IndexedDB
  database of the storage — every tab is told `ended: "reset"`, the worker
  retires (under the retire lock, so a stale tab asking for its name moves
  on), and the tabs reconnect to a fresh one (under a new name: a
  closing SharedWorker can still be matched by its old one — `demo/scope`),
  which starts from the snapshot again. From the wipe's start the holder
  answers no claim: a fresh worker started meanwhile waits on the lock and
  opens the wiped storage, rather than taking this one over.
- **A boot the browser interrupts is declined, not failed** (`errors.ts`):
  WebKit cuts a context's IndexedDB work short when the context is
  suspended (its page in the back/forward cache, a background tab's
  process) and that work stands in the way of another context on the same
  database (another tab, its worker). An open whose upgrade — creating a
  database: the stores' on a first visit or after a snapshot replaced
  outdated data, PGlite's IDBFS on every fresh one — is answered then is
  aborted ("Version change transaction on cached page is aborted to unblock
  other connections", WebCore's `IDBConnectionProxy::completeOpenDBRequest`;
  report-1795070221-uzvq63). A transaction in progress then is aborted on
  the server (`UniqueIDBDatabase::abortInProgressTransactionsOfSuspendedClientsIfNeeded`),
  which the context learns once it runs again: each request it still had
  queued fails "Attempt to <op> without an in-progress transaction" (PGlite's
  IDBFS sync deleting a removed file, report-1795189021-x5spzw), its commit
  "Transaction was aborted while its process was suspended". Nothing cut
  short committed. `serveBrowserHost` turns those errors
  (`primitives/dom/indexed-db-failure`'s `isSuspensionAbort`, anywhere in
  the cause chain) into
  `BootInterruptedError` (`{ kind: "interrupted" }`): the worker retires as
  after any thrown boot, and the page — running again — starts a fresh one
  past its generation (`demo/scope`). What it left is what a fresh open
  handles: no database, a lifecycle record still `seeding` (wiped), or a
  booted storage short of the cut write (as after a tab closed mid-write).
  The browser may also take a connection away from the worker
  (`ConnectionLoss`): CLOSE it (the spec's "forcibly close": WebKit does when
  the storage process serving it goes away — iOS reclaims it from a
  backgrounded page — or a versionchange reaches a suspended page; any engine
  when the site's data is cleared), or another context asks to delete or
  upgrade it (a `versionchange`). Every connection the storage holds is
  watched for it (`idb.ts`'s `watchConnection`): the stores' (`idbConnect`)
  and PGlite's IDBFS one, which `database/pglite`'s `WatchedIdbFs` hands to
  `HostStorage.watchConnection` as IDBFS opens it — IDBFS caches its
  connection and hears none of its events, so before, its next sync threw
  the bare `InvalidStateError` "The database connection is closing" and the
  demo's boot crashed (report-1796577235-yiii8t; the stores' one:
  report-1795442130-96l08u). A versionchange is answered by giving the
  connection up at once (the other context is not blocked); a close makes
  the next `transaction()` throw `ConnectionClosedByBrowserError`. Either
  way the storage's `lost` resolves at the first sign, and: during the open
  or the boot, the boot ends at once as `interrupted` (`serveBrowserHost`
  races it — Chromium fails a lost connection's pending requests
  `AbortError` and never fires their transaction's `abort`, so work on it
  may never settle; `idbDone` rejects at the first failed request for the
  same reason); while serving, the host ends `storage-lost`, its close
  flushes nothing it adopted (it cannot), and the pages follow to a fresh
  worker, which opens the storage again on what it last kept. The page
  reports each once (`demo/scope`: `HostBootInterrupted` with the refusal's
  `cause`, `HostStorageLost`). Proven in Chromium by
  `apps/website/landing/screenshot`'s `e2e/storage-closed.ts` (a forced close
  mid-boot and while serving, a delete from another page).
  Not reproducible in Playwright's WebKit, which neither keeps pages in the
  back/forward cache nor suspends processes.
  `hostDataStored` (the page's gate) never creates the database: an open
  that would upgrade means it is gone, and the creation is aborted — an
  empty version 1 without the object stores would never be upgraded by the
  host's own open.
- **The boot report says where the data came from** (`HostBoot.data`:
  `stored`, `snapshot`, …) and what opening the storage cost (a `storage`
  stage), in the page's `demo-host-boot` log line.

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: Where a browser host keeps its state: in memory (lost with the worker) or persistent (IndexedDB, named), declared once by the worker's entry point before boot (declareHostStorage / hostStorage). Gives PGlite its data dir and each in-memory host store (config, transcripts, attachment bytes, data files) a write-through store loaded at open; owns the lifecycle (fresh → seeded, a dead seed wiped, data written by newer code refused), the one-owner Web Lock with the version handoff between builds, and the wipe behind Reset.
- Core:
  - Uses: 23 symbols — full list in [REFERENCE.md](./REFERENCE.md)
    - `framework/browser-server/host-storage/stored` ×9
    - `framework/browser-server` ×9
    - `primitives/dom/indexed-db-failure` ×2
    - `packages/cancellation.createCancellation`
    - `packages/deadline.wallNow`
    - `primitives/dom/web-locks.webLocks`
  - Exports (types):
    - `BlobFree`
    - `BrowserHostStorage`
    - `DatabaseStart`
    - `DecodedHostSnapshot`
    - `EncodedHostSnapshot`
    - `HostSnapshot`
    - `HostSnapshotInput`
    - `HostSnapshotRef`
    - `HostStorage`
    - `HostStorageOrigin`
    - `HostStorageSpec`
    - `HostStorageStart`
    - `HostStore`
    - `HostStoreOptions`
    - `OnReadHostStore`
    - `OpenedHostStorage`
    - `SnapshotBlobRef`
    - `StoreBytes`
    - `StoredValue`
    - `StoreOf`
    - `WithBlobRefs`
    - `WorkerScope`
  - Exports (values):
    - `declareInitializedMemoryStorage`
    - `decodeHostSnapshot`
    - `encodeHostSnapshot`
    - `hostStorage`
    - `isSnapshotBlobRef`
    - `openHostStorage`
    - `serveBrowserHost`
    - `SNAPSHOT_BLOB_MIN_BYTES`
    - `snapshotBlobPath`
    - `StorageNewerThanCodeError`
    - `storedByteLength`
    - `takeHostSnapshot`
- Cross-plugin:
  - Imported by:
    - `config_v2/browser-store`
    - `conversations/transcript-source/memory`
    - `database/pglite`
    - `framework/tooling/web-artifacts`
    - `infra/attachments/memory-blobs`
    - `infra/paths/data-files/memory`
    - `ui/icons/sprites/bundled-symbols`
- Test helpers:
  - Core: `@plugins/framework/plugins/browser-server/plugins/host-storage/core/testing`
    - `declareMemoryHostStorage` — Declare that this process's browser host keeps its state in memory — what a test that boots a browser graph (PGlite and the in-memory host stores) declares before `bootBrowserHost`, as a host's entry point declares its storage.
- Sub-plugins:
  - **`stored`** — Whether this browser already holds a persistent browser host's data (hostDataStored(name)), read without booting anything — and the IndexedDB layout it reads, shared with host-storage's open (the…

<!-- AUTOGENERATED:END -->
