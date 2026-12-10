// ── A host's starting snapshot: its whole state, as one file ────────────────
//
// What a browser host can start from instead of an empty storage: the
// database's data directory (PGlite's `dumpDataDir`, a plain tar) and every
// host store's entries, taken from a host that already ran (a demo's seed, run
// once by the build — `../../cli`'s `takeHostSnapshot`). Times inside it are
// as they were at `takenAt`; whoever loads it shifts them to now (the
// database by its driver, each store by its owner's `shiftTime`).
//
// The file: `[u32 LE header length][header JSON][payloads…]`. The header holds
// the snapshot's facts and every store value as JSON, a binary value (a
// `Uint8Array`; a store never holds a `Blob` — `BlobFree`) replaced by `{ "$hostSnapshotPayload": <index> }`
// pointing at one payload range. Plain data only — a value of any other kind
// is refused when the snapshot is taken, not discovered when it is loaded.
//
// Bytes fetched on first read: a store whose owner declared `bytes:
// "on-read"` (`HostStoreOptions`: the stores that hold FILES — attachment
// bytes, data files) has each of its byte values of at least
// `SNAPSHOT_BLOB_MIN_BYTES` written OUT of the file, as a blob of its own
// named by the sha256 of its bytes (`EncodedHostSnapshot.blobs`, each
// distinct hash once: two entries holding the same bytes ship them once),
// and the value as a `SnapshotBlobRef` — what the loaded store holds until a
// reader asks for the bytes (`HostStore.resolveBlob`, fetched through
// `HostSnapshotRef.loadBlob`). So a first visit downloads only what its
// first screen reads. Below the threshold a value stays inline: a request per
// tiny value costs more than it saves.

const PAYLOAD = "$hostSnapshotPayload";
const BLOB = "$hostSnapshotBlob";
// 2: store values hold bytes, never a Blob (1 decoded a store's Blob back).
// 3: an on-read store's large bytes are blobs beside the file (`SnapshotBlobRef`).
const FORMAT = 3;

/** A host's whole state at one instant. */
export interface HostSnapshot {
  /** When it was taken (epoch ms): what its times are relative to. */
  takenAt: number;
  /** The migration hashes its database has applied. */
  migrations: string[];
  /**
   * PGlite's data directory (`dumpDataDir("none")`, a plain tar: the file is
   * compressed whole for the wire, which compresses it better than a gzip
   * inside it would — 3.6 vs 4.2 MB brotli for the workspace demo's).
   */
  database: Blob;
  /**
   * Every host store's entries, by store name. Decoded, a value of a store
   * whose bytes are fetched on read holds `SnapshotBlobRef`s where its large
   * bytes were.
   */
  stores: Record<string, Array<[key: string, value: unknown]>>;
}

/** What to encode: the snapshot, and which of its stores' bytes are fetched on read. */
export interface HostSnapshotInput extends HostSnapshot {
  /**
   * The stores whose owner declared `bytes: "on-read"`: their byte values of
   * at least `SNAPSHOT_BLOB_MIN_BYTES` become blobs beside the file.
   */
  bytesOnRead?: readonly string[];
}

/** A snapshot as the build ships it: the file, and the blobs it refers to by hash. */
export interface EncodedHostSnapshot {
  file: Uint8Array;
  /** Every distinct blob the file's refs name, by its sha256 (hex). */
  blobs: Map<string, Uint8Array>;
}

/**
 * Store bytes kept out of the snapshot file: a blob beside it, named by the
 * sha256 (hex) of its bytes, fetched the first time a reader asks for them
 * (`HostStore.resolveBlob`). `length` is the bytes' size, so a listing or a
 * stat answers without fetching them.
 */
export interface SnapshotBlobRef {
  readonly $hostSnapshotBlob: {
    readonly hash: string;
    readonly length: number;
  };
}

/** True when `value` is a `SnapshotBlobRef` (bytes not fetched yet). */
export function isSnapshotBlobRef(value: unknown): value is SnapshotBlobRef {
  return (
    value !== null &&
    typeof value === "object" &&
    !ArrayBuffer.isView(value) &&
    BLOB in value
  );
}

/** The size of bytes a store holds, fetched or not. */
export function storedByteLength(bytes: Uint8Array | SnapshotBlobRef): number {
  return isSnapshotBlobRef(bytes)
    ? bytes.$hostSnapshotBlob.length
    : bytes.byteLength;
}

/**
 * Byte values of an on-read store at least this large are blobs of their
 * own; smaller ones stay in the file. 16 KB: below it a request's own cost
 * (headers, a round trip) is most of what it would save.
 */
export const SNAPSHOT_BLOB_MIN_BYTES = 16 * 1024;

/** Where a blob sits, relative to the snapshot file's dir (the build writes it, the generated module fetches it). */
export function snapshotBlobPath(hash: string): string {
  if (!/^[0-9a-f]{64}$/.test(hash))
    throw new Error(`[host-snapshot] ${JSON.stringify(hash)} is not a sha256`);
  return `blobs/${hash}.bin`;
}

/** The sha256 of `bytes`, hex — what names a blob. */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Where a host finds the snapshot it ships, and which one it is: what the
 * build generates beside the worker (`@browser-host-snapshot/<host>`).
 */
export interface HostSnapshotRef {
  /** The hash of the file's bytes: two snapshots are the same iff it is. */
  version: string;
  /** When it was taken (epoch ms): a later one is newer. */
  takenAt: number;
  /**
   * The file's bytes (fetched from beside the module the build generated),
   * each chunk told to `onProgress` as it arrives; throws when it cannot.
   */
  load(
    onProgress?: (url: string, received: number, total: number) => void,
  ): Promise<Uint8Array>;
  /**
   * The bytes of the blob named `hash` (`snapshotBlobPath`, fetched from
   * beside the module); throws when it cannot. Unchecked: the storage checks
   * their length and hash (`HostStore.resolveBlob`).
   */
  loadBlob(hash: string): Promise<Uint8Array>;
}

interface Header {
  format: number;
  takenAt: number;
  migrations: string[];
  database: number;
  stores: Record<string, Array<[string, unknown]>>;
  /** Every blob the refs name, each once. */
  blobs: Array<{ hash: string; length: number }>;
  payloads: Array<{
    kind: "bytes" | "blob";
    type: string;
    offset: number;
    length: number;
  }>;
}

/**
 * The snapshot as one file and the blobs it refers to. Throws on a store
 * value that is not plain data.
 */
export async function encodeHostSnapshot(
  snapshot: HostSnapshotInput,
): Promise<EncodedHostSnapshot> {
  const blobs = new Map<string, Uint8Array>();
  const onRead = new Set(snapshot.bytesOnRead ?? []);
  for (const name of onRead)
    if (!(name in snapshot.stores))
      throw new Error(
        `[host-snapshot] bytesOnRead names store "${name}", which the snapshot does not hold`,
      );
  const parts: Uint8Array[] = [];
  const payloads: Header["payloads"] = [];
  let offset = 0;
  const add = (
    bytes: Uint8Array,
    kind: "bytes" | "blob",
    type: string,
  ): number => {
    parts.push(bytes);
    payloads.push({ kind, type, offset, length: bytes.byteLength });
    offset += bytes.byteLength;
    return payloads.length - 1;
  };
  const encode = async (
    value: unknown,
    path: string,
    bytesOnRead: boolean,
  ): Promise<unknown> => {
    if (
      value === null ||
      typeof value === "string" ||
      typeof value === "boolean" ||
      (typeof value === "number" && Number.isFinite(value))
    )
      return value;
    if (value instanceof Uint8Array) {
      if (!bytesOnRead || value.byteLength < SNAPSHOT_BLOB_MIN_BYTES)
        return { [PAYLOAD]: add(value, "bytes", "") };
      const hash = await sha256Hex(value);
      if (!blobs.has(hash)) blobs.set(hash, value);
      const ref: SnapshotBlobRef = {
        [BLOB]: { hash, length: value.byteLength },
      };
      return ref;
    }
    if (Array.isArray(value))
      return Promise.all(
        value.map((v, i) => encode(v, `${path}[${i}]`, bytesOnRead)),
      );
    if (
      typeof value === "object" &&
      Object.getPrototypeOf(value) === Object.prototype
    ) {
      for (const reserved of [PAYLOAD, BLOB])
        if (reserved in value)
          throw new Error(
            `[host-snapshot] ${path} holds the reserved key "${reserved}"`,
          );
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value))
        if (v !== undefined)
          out[k] = await encode(v, `${path}.${k}`, bytesOnRead);
      return out;
    }
    throw new Error(
      `[host-snapshot] ${path} is not plain data (${Object.prototype.toString.call(value)}): a store value must be JSON or a Uint8Array (bytes, never a Blob: WebKit's IndexedDB cannot store one)`,
    );
  };
  const database = add(
    new Uint8Array(await snapshot.database.arrayBuffer()),
    "blob",
    snapshot.database.type,
  );
  const stores: Header["stores"] = {};
  for (const [name, entries] of Object.entries(snapshot.stores)) {
    stores[name] = [];
    for (const [key, value] of entries)
      stores[name].push([
        key,
        await encode(value, `${name}[${key}]`, onRead.has(name)),
      ]);
  }
  const header: Header = {
    format: FORMAT,
    takenAt: snapshot.takenAt,
    migrations: snapshot.migrations,
    database,
    stores,
    blobs: [...blobs].map(([hash, bytes]) => ({
      hash,
      length: bytes.byteLength,
    })),
    payloads,
  };
  const headerBytes = new TextEncoder().encode(JSON.stringify(header));
  const out = new Uint8Array(4 + headerBytes.byteLength + offset);
  new DataView(out.buffer).setUint32(0, headerBytes.byteLength, true);
  out.set(headerBytes, 4);
  let at = 4 + headerBytes.byteLength;
  for (const p of parts) {
    out.set(p, at);
    at += p.byteLength;
  }
  return { file: out, blobs };
}

/** What a decoded file holds: the snapshot, and the blobs its refs name (fetched apart). */
export interface DecodedHostSnapshot extends HostSnapshot {
  blobs: ReadonlyArray<{ hash: string; length: number }>;
}

/** The snapshot a file holds. Throws on a file of another format. */
export function decodeHostSnapshot(file: Uint8Array): DecodedHostSnapshot {
  const headerLength = new DataView(
    file.buffer,
    file.byteOffset,
    file.byteLength,
  ).getUint32(0, true);
  const header = JSON.parse(
    new TextDecoder().decode(file.subarray(4, 4 + headerLength)),
  ) as Header;
  if (header.format !== FORMAT)
    throw new Error(
      `[host-snapshot] a snapshot of format ${String(header.format)}, this code reads ${FORMAT}`,
    );
  const base = 4 + headerLength;
  const payload = (index: number, kind: "bytes" | "blob") => {
    const p = header.payloads[index];
    if (p === undefined)
      throw new Error(`[host-snapshot] no payload #${index}`);
    if (p.kind !== kind)
      throw new Error(
        `[host-snapshot] payload #${index} is ${p.kind}, read as ${kind}`,
      );
    // A copy: the value outlives the file's buffer.
    return {
      p,
      bytes: file.slice(base + p.offset, base + p.offset + p.length),
    };
  };
  const blobLengths = new Map(header.blobs.map((b) => [b.hash, b.length]));
  const decode = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(decode);
    if (value !== null && typeof value === "object") {
      if (PAYLOAD in value)
        return payload((value as Record<string, number>)[PAYLOAD]!, "bytes")
          .bytes;
      // A blob's ref is kept as it is: the store's owner fetches it on read.
      // It names a blob the header lists, or the file is broken.
      if (BLOB in value) {
        const ref = (value as SnapshotBlobRef)[BLOB];
        if (blobLengths.get(ref.hash) !== ref.length)
          throw new Error(
            `[host-snapshot] a ref names blob ${String(ref.hash)} (${String(ref.length)} bytes), which the file's blob list does not hold`,
          );
        return value;
      }
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => [k, decode(v)]),
      );
    }
    return value;
  };
  const db = payload(header.database, "blob");
  const database = new Blob([db.bytes], { type: db.p.type });
  return {
    takenAt: header.takenAt,
    migrations: header.migrations,
    database,
    blobs: header.blobs,
    stores: Object.fromEntries(
      Object.entries(header.stores).map(([name, entries]) => [
        name,
        entries.map(([k, v]): [string, unknown] => [k, decode(v)]),
      ]),
    ),
  };
}
