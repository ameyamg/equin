import type { Mount } from "@plugins/infra/plugins/paths/plugins/data-files/core";
import { createSemaphore } from "@plugins/packages/plugins/semaphore/core";
import { createCoalescer } from "@plugins/packages/plugins/coalesce/core";
import { nonTokenNamesOf, type PrototypeMeta } from "../../core";
import {
  listingKey,
  metaOf,
  readFolderListing,
  scanPrototype,
  type FolderListing,
  type ReadableScan,
  type ScannedPrototype,
} from "../../shared/list-metas";
import {
  isPrototypeDirName,
  listPrototypeDirNames,
} from "../../shared/read-folder";
import {
  decodeKeptScans,
  encodeKeptScans,
  type KeptScan,
} from "../../shared/kept-scans";
import type { KeptScansStore } from "./kept-scans-store";

// The prototypes tree as the server holds it: one record per folder, moved by
// the watch and nothing else. The gallery list is composed from the records —
// no file system call — so reading it costs the same however often it is read,
// and an edit costs a re-read of the one folder it touched.
//
// Why records rather than re-listing on each read: a list read used to stat and
// list every folder (~570 calls for 132 prototypes, one after another), which
// on a host whose stats stall took 5–24 s, held a read-admission slot the whole
// time, and left other tabs' subscriptions unanswered behind it. The watch
// already names the folders that moved; the records are what it moves.
//
// Why the scans are kept across restarts (`shared/kept-scans.ts`, through the
// `PrototypeKeptScans` store): the records are the process's, so every restart
// used to read and validate every folder's bytes again in its first list
// (~620 files, 22 MB on main, 2026-12-18: 2–8 s of I/O queued behind the
// restart's own). A scan is a function of its folder's listing and of the
// scanning code, so the first load takes the kept scan of every folder whose
// listing key still matches, and reads only the folders that moved since.

/** One folder: its listing, and its bytes read once some reader asked. */
interface FolderRecord {
  listing: FolderListing;
  key: string;
  /**
   * The folder read, validated and parsed — on the first list after the record
   * was (re)made, never before (a backend nobody opens the gallery on reads no
   * prototype's bytes). Kept only while readable.
   */
  scanned: Promise<ScannedPrototype> | null;
  /** That scan once read, while readable — what the records keep across restarts. */
  readable: ReadableScan | null;
}

/** What one refresh moved. */
export interface RecordsRefresh {
  /**
   * The prototypes whose files moved — added, removed or edited (signature:
   * every file's size and mtime), by name. Exactly the ones whose `rev`, and so
   * their open frames, change.
   */
  moved: string[];
  /** Whether anything the list shows may have changed (`moved`, or a subdir or birth time). */
  listChanged: boolean;
}

/** The folders a refresh re-reads: every one (a rescan, the baseline), or these. */
export type RecordsScope = "all" | ReadonlySet<string>;

/**
 * The records over one tree. The server holds one, over `prototypesFiles`
 * (`watcher.ts`); a test holds its own over a mount.
 */
export class PrototypeRecords {
  /** `null` until the first refresh of `"all"`: nothing to compose from yet. */
  private records: Map<string, FolderRecord> | null = null;
  /**
   * Folder reads at once: a first list after boot reads every folder (~300
   * files), which must not open them all together.
   */
  private readonly reads = createSemaphore(8);
  /** A scan was read since the scans were last kept. */
  private unkept = false;
  /** One keep at a time; a list that read meanwhile folds into the next. */
  private readonly keeps = createCoalescer({
    name: "prototypes-files.keep-scans",
    rootEntry: "prototypes:keep-scans",
    run: () => this.keep(),
  });

  constructor(
    private readonly mount: Mount,
    private readonly kept: KeptScansStore,
  ) {}

  /** Whether a refresh of `"all"` has completed — what a scoped refresh needs. */
  loaded(): boolean {
    return this.records !== null;
  }

  /** Whether a prototype of this name is in the records. */
  has(name: string): boolean {
    return this.records?.has(name) === true;
  }

  /**
   * Forget everything (the watcher stopped): nothing moves the records any
   * more, so nothing may be composed from them.
   */
  reset(): void {
    this.records = null;
  }

  /** Every prototype name in the records, sorted. */
  names(): string[] {
    if (this.records === null) throw notLoaded();
    return [...this.records.keys()].sort();
  }

  /**
   * Re-read the listings of `scope`'s folders (a stat and a listing each — no
   * file read) and replace the records whose listing moved. A record whose
   * listing did not move keeps its scan.
   *
   * Callers serialize refreshes (the watcher's coalescer): two at once could
   * each apply an older listing over a newer one.
   */
  async refresh(scope: RecordsScope): Promise<RecordsRefresh> {
    if (scope === "all") return this.refreshAll();
    if (this.records === null) throw notLoaded();
    const records = this.records;
    const names = [...scope].filter(isPrototypeDirName);
    const listings = await Promise.all(
      names.map((name) => readFolderListing(this.mount, name)),
    );
    const moved: string[] = [];
    let listChanged = false;
    names.forEach((name, i) => {
      const outcome = this.apply(records, name, listings[i] ?? null);
      if (outcome.moved) moved.push(name);
      if (outcome.changed) listChanged = true;
    });
    return { moved, listChanged };
  }

  private async refreshAll(): Promise<RecordsRefresh> {
    const previous = this.records;
    // The first load seeds the scans a previous process kept, beside the
    // listings (a later rescan has its own records to compare against).
    const [names, kept] = await Promise.all([
      listPrototypeDirNames(this.mount),
      previous === null ? this.readKept() : null,
    ]);
    // Every folder at once, not one after another: each is a stat and a
    // listing, and in series each await queues behind whatever else holds the
    // event loop.
    const listings = await Promise.all(
      names.map((name) => readFolderListing(this.mount, name)),
    );
    const records = new Map<string, FolderRecord>();
    names.forEach((name, i) => {
      const listing = listings[i] ?? null;
      if (listing === null) return;
      const known = previous?.get(name);
      const key = listingKey(listing);
      if (known?.key === key) {
        records.set(name, known);
        return;
      }
      const keptScan = kept?.get(name);
      const seed = keptScan?.key === key ? keptScan.scanned : null;
      records.set(name, {
        listing,
        key,
        scanned: seed === null ? null : Promise.resolve(seed),
        readable: seed,
      });
    });
    const moved: string[] = [];
    let listChanged = previous === null;
    for (const [name, record] of records) {
      const known = previous?.get(name);
      if (known?.listing.signature !== record.listing.signature)
        moved.push(name);
      if (known?.key !== record.key) listChanged = true;
    }
    for (const name of previous?.keys() ?? []) {
      if (records.has(name)) continue;
      moved.push(name);
      listChanged = true;
    }
    this.records = records;
    return { moved, listChanged };
  }

  /** Put one folder's fresh listing (`null`: gone) into `records`. */
  private apply(
    records: Map<string, FolderRecord>,
    name: string,
    listing: FolderListing | null,
  ): { moved: boolean; changed: boolean } {
    const known = records.get(name);
    if (listing === null) {
      if (known === undefined) return { moved: false, changed: false };
      records.delete(name);
      return { moved: true, changed: true };
    }
    const key = listingKey(listing);
    if (known?.key === key) return { moved: false, changed: false };
    records.set(name, { listing, key, scanned: null, readable: null });
    return {
      moved: known?.listing.signature !== listing.signature,
      changed: true,
    };
  }

  /**
   * Every prototype, as the gallery lists it — composed from the records: only
   * a folder whose record was (re)made since the last list has its bytes read.
   * Each folder's references are judged against the names in the records now.
   */
  async list(): Promise<PrototypeMeta[]> {
    // Loading the records is the caller's (the server's list loads them on
    // demand, `ensurePrototypeRecords`): with none, there is nothing to
    // compose from.
    const records = this.records;
    if (records === null) throw notLoaded();
    const names = this.names();
    const nonTokenNames = nonTokenNamesOf(names);
    const scanned = await Promise.all(
      names.map((name) => {
        const record = records.get(name);
        if (record === undefined) throw new Error(`no record for ${name}`);
        return this.scanned(name, record, nonTokenNames);
      }),
    );
    // Keep what this list read, after it answered: nobody waits on it.
    if (this.unkept) this.keeps.trigger();
    return scanned.map((s) => metaOf(s, names));
  }

  /** The scans a previous process kept, by folder name — none when it kept none. */
  private async readKept(): Promise<Map<string, KeptScan>> {
    const encoded = await this.kept.read();
    return encoded === null ? new Map() : decodeKeptScans(encoded);
  }

  /** Keep every readable scan the records hold now, in place of the last kept. */
  private async keep(): Promise<void> {
    const records = this.records;
    if (records === null) return;
    this.unkept = false;
    const scans = new Map<string, KeptScan>();
    for (const [name, record] of records) {
      if (record.readable !== null)
        scans.set(name, { key: record.key, scanned: record.readable });
    }
    await this.kept.write(encodeKeptScans(scans));
  }

  /** `record`'s scan, read now when it has none (or one judged against other non-token names). */
  private scanned(
    name: string,
    record: FolderRecord,
    nonTokenNames: readonly string[],
  ): Promise<ScannedPrototype> {
    const held = record.scanned;
    if (held !== null) {
      return held.then((s) =>
        !s.readable || sameNames(s.scan.nonTokenNames, nonTokenNames)
          ? s
          : this.rescan(name, record, nonTokenNames),
      );
    }
    return this.rescan(name, record, nonTokenNames);
  }

  private rescan(
    name: string,
    record: FolderRecord,
    nonTokenNames: readonly string[],
  ): Promise<ScannedPrototype> {
    // An unreadable folder's error is the moment's, and so is a failed read:
    // neither is kept, so the next list reads the folder again.
    const read: Promise<ScannedPrototype> = this.reads
      .run(() => scanPrototype(this.mount, name, record.listing, nonTokenNames))
      .then(
        (s) => {
          if (record.scanned === read) {
            if (s.readable) {
              record.readable = s;
              this.unkept = true;
            } else {
              record.scanned = null;
              record.readable = null;
            }
          }
          return s;
        },
        (err: unknown) => {
          if (record.scanned === read) {
            record.scanned = null;
            record.readable = null;
          }
          throw err;
        },
      );
    record.scanned = read;
    return read;
  }
}

function sameNames(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((name, i) => name === b[i]);
}

function notLoaded(): Error {
  return new Error(
    "the prototypes records are read before their first refresh of the whole tree — load them first (the server's ensurePrototypeRecords)",
  );
}
