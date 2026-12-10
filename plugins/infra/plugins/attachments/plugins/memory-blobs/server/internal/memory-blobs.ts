import {
  hostStorage,
  isSnapshotBlobRef,
  type OnReadHostStore,
  type SnapshotBlobRef,
} from "@plugins/framework/plugins/browser-server/plugins/host-storage/core";
import {
  pipeBounded,
  type AttachmentBlobsImpl,
} from "@plugins/infra/plugins/attachments/server";

/** An attachment's bytes, or — loaded from a snapshot, not read yet — the ref to fetch them by. */
type Held = Uint8Array | SnapshotBlobRef;

/**
 * Attachment bytes in memory, keyed by the attachment id (the key its row
 * records), held in memory and written through to `persisted()` — the host's
 * `attachment-blobs` store, so a persistent host keeps them across reloads;
 * loaded on first use, never at module evaluation. Kept as bytes, a Blob made
 * on each read: a host store never holds a Blob (WebKit's IndexedDB cannot
 * store one). Bytes hold no instant: a snapshot's shift leaves them as they
 * are.
 *
 * The store's bytes are `on-read`: large ones a snapshot started it with are
 * a ref until an attachment is read (a before/after PNG, a picture), then
 * fetched once (`resolveBlob`) and put back in place of the ref. A fetch that
 * fails throws — the serve route answers an error, never an empty file.
 */
export function createMemoryBlobs(
  persisted: () => OnReadHostStore<Held>,
): AttachmentBlobsImpl {
  let held: Map<string, Held> | null = null;
  const blobs = (): Map<string, Held> => (held ??= new Map(persisted().loaded));
  return {
    async write(id, _filename, bytes, maxBytes) {
      const chunks: Uint8Array[] = [];
      const size = await pipeBounded(bytes, maxBytes, (chunk) => {
        chunks.push(chunk);
      });
      const whole = new Uint8Array(size);
      let at = 0;
      for (const chunk of chunks) {
        whole.set(chunk, at);
        at += chunk.byteLength;
      }
      blobs().set(id, whole);
      persisted().put(id, whole);
      return { key: id, size };
    },
    async read(key) {
      const value = blobs().get(key);
      if (value === undefined) return null;
      if (!isSnapshotBlobRef(value)) return new Blob([value as BlobPart]);
      const bytes = await persisted().resolveBlob(value);
      // Kept in place of the ref — unless the attachment was replaced or
      // dropped while the bytes were on their way.
      if (blobs().get(key) === value) {
        blobs().set(key, bytes);
        persisted().put(key, bytes);
      }
      return new Blob([bytes as BlobPart]);
    },
    async delete(key) {
      blobs().delete(key);
      persisted().delete(key);
    },
    async ensureRoot() {},
  };
}

/** The bytes this host boots: one store per process, in the host's declared storage. */
export const memoryBlobs: AttachmentBlobsImpl = createMemoryBlobs(() =>
  hostStorage().store<Uint8Array, "on-read">("attachment-blobs", {
    bytes: "on-read",
    shiftTime: (bytes) => bytes,
  }),
);
