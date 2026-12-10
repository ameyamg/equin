// A browser host's starting snapshot, as its worker imports it: the module
// web-artifacts generates beside the snapshot file it built for the host
// (`web-artifacts/core/internal/host-snapshots.ts`, from the host's
// `bin/browser-host.snapshot.ts`) and links into the worker tree as
// `@browser-host-snapshot/<pluginPath>`. Typed here rather than through a
// tsconfig path: the module exists only in a built dist.
declare module "@browser-host-snapshot/*" {
  /** Which snapshot the build took (its file's hash), when, its size, its bytes and its blobs' (fetched on read). */
  const snapshot: {
    readonly version: string;
    readonly takenAt: number;
    readonly bytes: number;
    /** The file's bytes, each chunk told to `onProgress` as it arrives (`url`, bytes received of `bytes`). */
    load(
      onProgress?: (url: string, received: number, total: number) => void,
    ): Promise<Uint8Array>;
    /** The bytes of the blob named `hash` (beside the file); throws when the fetch fails. Unchecked: host-storage checks them. */
    loadBlob(hash: string): Promise<Uint8Array>;
  };
  export default snapshot;
}
