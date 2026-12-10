import { HostRefusedError } from "@plugins/framework/plugins/browser-server/core";

/**
 * The storage belongs to newer code than this worker's: its stored data was
 * migrated (or seeded) by a newer build, or a newer build's worker holds it.
 * Booting would run old code over the new schema, so the host refuses
 * (`{ kind: "outdated" }`), and the tab asks for a reload — which loads the
 * newer build.
 */
export class StorageNewerThanCodeError extends HostRefusedError {
  constructor(detail: string) {
    super({ kind: "outdated" }, detail);
    this.name = "StorageNewerThanCodeError";
  }
}

/**
 * How the browser took a connection away from this worker:
 * - `closed` — it closed it (the IndexedDB spec's "forcibly close"): WebKit
 *   does when the storage process serving it goes away (iOS reclaims it from
 *   a backgrounded page: "Connection to Indexed Database server lost") and
 *   when a versionchange reaches a suspended page; any engine may when the
 *   site's data is cleared.
 * - `versionchange` — another context asked to delete or upgrade the
 *   database (the site's data cleared, a page's wipe): the connection is
 *   given up at once (`idb.ts`'s `watchConnection`), so that context is not
 *   blocked by it.
 */
export type ConnectionLoss = "closed" | "versionchange";

/**
 * The browser took away a connection this worker held and never closed
 * itself (`idb.ts`'s `watchConnection` says when, for every connection the
 * storage holds — the stores' and PGlite's IDBFS one). Not a fault of this
 * code: the browser reclaimed it.
 */
export class ConnectionClosedByBrowserError extends Error {
  constructor(
    readonly database: string,
    readonly loss: ConnectionLoss,
    cause: unknown,
  ) {
    super(
      loss === "closed"
        ? `[host-storage] the browser closed IndexedDB ${database} under this worker (it was never closed here)`
        : `[host-storage] another context asked to delete or upgrade IndexedDB ${database}, so this worker gave its connection up`,
    );
    this.name = "ConnectionClosedByBrowserError";
    this.cause = cause;
  }
}

/** Whether `err`, or an error in its `cause` chain, is the browser closing a connection (`ConnectionClosedByBrowserError`). */
export function isClosedByBrowser(err: unknown): boolean {
  const seen = new Set<unknown>();
  for (let e: unknown = err; e != null && !seen.has(e);) {
    if (e instanceof ConnectionClosedByBrowserError) return true;
    seen.add(e);
    e = typeof e === "object" && "cause" in e ? e.cause : null;
  }
  return false;
}

/** Longest interruption text the page is told (and reports). */
const MAX_INTERRUPTION_CHARS = 300;

/**
 * What cut the boot short, in words the page reports: the browser's close
 * (which database, and how) when it was one, else the error's own message
 * (a suspension abort's).
 */
function interruptionOf(err: unknown): string {
  const seen = new Set<unknown>();
  for (let e: unknown = err; e != null && !seen.has(e);) {
    if (e instanceof ConnectionClosedByBrowserError) return e.message;
    seen.add(e);
    e = typeof e === "object" && "cause" in e ? e.cause : null;
  }
  const text = err instanceof Error ? err.message : String(err);
  return text.length > MAX_INTERRUPTION_CHARS
    ? `${text.slice(0, MAX_INTERRUPTION_CHARS)}…`
    : text;
}

/**
 * The boot was cut short by the browser — it suspended the page
 * (`isSuspensionAbort`), or closed the storage's connection under it
 * (`isClosedByBrowser`) — not by a fault: the host declines
 * (`{ kind: "interrupted" }`) and the page starts it again on a fresh worker.
 * The storage is left as its last committed transaction left it — a
 * database never created, a lifecycle record still `seeding` (which the next
 * open wipes and seeds again), or a booted one short of the write that was
 * cut, as after a tab closed mid-write.
 */
export class BootInterruptedError extends HostRefusedError {
  /**
   * `lost`: the connection the browser took away, when the storage knew —
   * what the page is told, since the boot's own error may not say (a request
   * in flight fails `AbortError`).
   */
  constructor(
    cause: unknown,
    lost: ConnectionClosedByBrowserError | null = null,
  ) {
    super(
      { kind: "interrupted", cause: interruptionOf(lost ?? cause) },
      "the browser cut the storage's IndexedDB work short (it suspended the page — back/forward cache, a background tab — or closed the connection under it)",
    );
    this.name = "BootInterruptedError";
    this.cause = cause;
  }
}

/**
 * The browser would not open one of the storage's IndexedDB databases: its own
 * storage failed or refused this context (`indexed-db-failure`'s
 * `unavailable`: WebKit's `UnknownError` "Unable to open database file on
 * disk", report-1795766338-jy60yr; `QuotaExceededError`; `SecurityError`).
 * Not a fault of this code, and nothing in IndexedDB was touched: `open.ts`
 * serves the storage from memory for this visit instead.
 */
export class StorageUnavailableError extends Error {
  constructor(
    database: string,
    /** The browser's refusal, as `name: message`. */
    readonly refusal: string,
    cause: unknown,
  ) {
    super(
      `[host-storage] the browser would not open IndexedDB ${database}: ${refusal}`,
    );
    this.name = "StorageUnavailableError";
    this.cause = cause;
  }
}

/**
 * Bytes a store holds as a `SnapshotBlobRef` could not be had: the fetch
 * failed (offline, the build's files gone), they were not the bytes the ref
 * names (length or hash), or nothing can fetch them here (a storage with no
 * snapshot, or data that started from another snapshot than this code
 * ships). A reader shows it — it never reads as an empty file.
 */
export class SnapshotBlobUnavailableError extends Error {
  constructor(
    readonly hash: string,
    detail: string,
    cause?: unknown,
  ) {
    super(
      `[host-storage] stored bytes ${hash.slice(0, 12)}… are not here yet and could not be fetched: ${detail}`,
    );
    this.name = "SnapshotBlobUnavailableError";
    if (cause !== undefined) this.cause = cause;
  }
}
