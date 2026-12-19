import { z } from "zod";
import {
  wholeList,
  wholeRecord,
} from "@plugins/packages/plugins/list-bound/core";
import { defineSourceSet } from "@plugins/packages/plugins/source-digest/core";
import { PrototypeMetaSchema, PrototypeProblemSchema } from "../core";
import { signatureOfFiles } from "./folder-signature";
import type { FolderListing, ReadableScan } from "./list-metas";

// The server's per-folder records (`server/internal/records.ts`), kept across
// restarts: each folder's listing (birth time, subdirs, every file's size and
// mtime) and its scan, and the journal mark the listings hold as of. A scan is
// a pure function of its folder's bytes and of the code that read them, so it
// is kept under both: its listing, and the digest of the scanning code
// (`keptScanCode`) for the whole set, which the host's store stamps it with.
// A listing holds while the tree's journal names nothing in its folder since
// the mark. A restart then lists the folders the journal names, reads the
// bytes of those that moved, and touches nothing else.
//
// Why the scans: every restart used to read and validate every prototype's
// text whole (~620 files, 22 MB on main, 2026-12-18) in the first list read —
// 2–8 s of I/O queued behind the restart's own, with a tab waiting on the
// gallery. Why the listings and the mark: with the scans alone, the first load
// still had to stat and list all 228 folders (~1,100 file system calls at
// once) to learn which scans still held — 2.8–8.2 s on main's loaded restarts
// (2026-12-18), the read holding a read-admission slot through the herd.

/**
 * The code a kept scan is a function of: the scan and the meta it composes
 * (`list-metas.ts`) and this shape. A store stamps what it keeps with this
 * set's digest, so a scan read by other code is never served.
 */
export const keptScanCode = defineSourceSet(
  "the prototypes list's per-folder scan and the shape it is kept in across restarts",
);
keptScanCode.include(import.meta);

/**
 * One folder as the records kept it: its listing, and its scan once some list
 * read it (`null` before, or while unreadable).
 */
export interface KeptFolder {
  listing: FolderListing;
  scanned: ReadableScan | null;
}

/** Every folder the records held, and the journal mark they held as of. */
export interface KeptRecords {
  /**
   * The tree's journal mark (`KeptScansStore.mark`) every folder the journal
   * names nothing for since is listed as of — `null` when the host has none.
   */
  mark: string | null;
  folders: ReadonlyMap<string, KeptFolder>;
}

const SCAN_REASON =
  "one prototype folder's own files and the names they reference — a handful each";

const KeptFileSchema = z.object({
  name: z.string(),
  problems: wholeList(PrototypeProblemSchema, { reason: SCAN_REASON }),
  tokens: wholeList(z.string(), { reason: SCAN_REASON }),
  nonTokenRefs: wholeList(z.string(), { reason: SCAN_REASON }),
});

const KeptScanSchema = z.object({
  base: PrototypeMetaSchema.omit({ problems: true }),
  folderProblems: wholeList(PrototypeProblemSchema, { reason: SCAN_REASON }),
  files: wholeList(KeptFileSchema, { reason: SCAN_REASON }),
  nonTokenNames: wholeList(z.string(), { reason: SCAN_REASON }),
});

const KeptListingSchema = z.object({
  createdAt: z.number(),
  files: wholeList(
    z.object({ name: z.string(), size: z.number(), mtimeMs: z.number() }),
    { reason: SCAN_REASON },
  ),
  subdirs: wholeList(z.string(), { reason: SCAN_REASON }),
});

const KeptRecordsSchema = z.object({
  mark: z.string().nullable(),
  folders: wholeRecord(
    z.object({ listing: KeptListingSchema, scan: KeptScanSchema.nullable() }),
    {
      reason:
        "one record per prototype folder on disk — the records hold them all, and keep them all",
    },
  ),
});

/** The records, as a store keeps them. */
export function encodeKeptRecords(kept: KeptRecords): string {
  const out: z.input<typeof KeptRecordsSchema> = {
    mark: kept.mark,
    folders: {},
  };
  for (const [name, { listing, scanned }] of kept.folders) {
    out.folders[name] = {
      listing: {
        createdAt: listing.createdAt,
        files: listing.files,
        subdirs: listing.subdirs,
      },
      scan:
        scanned === null
          ? null
          : {
              base: scanned.base,
              folderProblems: scanned.scan.folderProblems,
              files: scanned.scan.files.map((f) => ({
                name: f.name,
                problems: f.problems,
                tokens: [...f.tokens],
                nonTokenRefs: [...f.nonTokenRefs],
              })),
              nonTokenNames: [...scanned.scan.nonTokenNames],
            },
    };
  }
  return JSON.stringify(out);
}

/**
 * What {@link encodeKeptRecords} wrote. Throws on anything else: the store
 * hands back only what this code wrote (its stamp is this code's digest), so a
 * malformed one is a broken store, not a stale one.
 */
export function decodeKeptRecords(encoded: string): KeptRecords {
  const parsed = KeptRecordsSchema.parse(JSON.parse(encoded));
  const folders = new Map<string, KeptFolder>();
  for (const [name, kept] of Object.entries(parsed.folders)) {
    const listing: FolderListing = {
      ...kept.listing,
      signature: signatureOfFiles(kept.listing.files),
    };
    const scan = kept.scan;
    folders.set(name, {
      listing,
      scanned:
        scan === null
          ? null
          : {
              readable: true,
              base: scan.base,
              scan: {
                dirName: name,
                folderProblems: scan.folderProblems,
                files: scan.files.map((f) => ({
                  name: f.name,
                  problems: f.problems,
                  tokens: new Set(f.tokens),
                  nonTokenRefs: new Set(f.nonTokenRefs),
                })),
                nonTokenNames: scan.nonTokenNames,
              },
            },
    });
  }
  return { mark: parsed.mark, folders };
}
