import {
  createCancellation,
  type Cancellation,
} from "@plugins/packages/plugins/cancellation/core";
import { useEffect, useSyncExternalStore } from "react";
import {
  transportScoped,
  useTransport,
  type Transport,
} from "@plugins/primitives/plugins/networking/web";
import { allowAssetRoute } from "@plugins/primitives/plugins/networking/plugins/request-guard/web";
import type { AssetPath } from "../../core";
// `ASSET_PATH`: with asset-src.ts and asset-url.ts, this module is the one reader of an asset's path.
import { ASSET_PATH, unavailableMessage } from "../../core";

/**
 * An asset's bytes in this subtree — what a reader that decodes the bytes
 * itself (a text listing, a markdown preview) gets where an element would get
 * a `src` (`useAssetSrc`):
 * - `loading` — being fetched through the transport (or no asset asked);
 * - `ready` — the bytes;
 * - `unavailable` — the route needs the computer and none is behind the
 *   transport (`message` says so in the one sentence every surface uses);
 * - `error` — the transport answered with a failure (`status` when it was
 *   an HTTP answer).
 */
export type AssetBytes =
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly bytes: ArrayBuffer }
  | { readonly kind: "unavailable"; readonly message: string }
  | {
      readonly kind: "error";
      readonly message: string;
      readonly status?: number;
    };

const LOADING: AssetBytes = Object.freeze({ kind: "loading" });

interface Entry {
  refs: number;
  readonly cancellation: Cancellation;
}

/**
 * The assets read as bytes on one transport: each path fetched once while any
 * reader holds it, shared by every reader, forgotten once the last lets go.
 * Readers read the states only through the snapshot (a new map on every
 * change), as `useAssetSrc`'s blob store does — an answer read off the store
 * itself could be memoized on the asset alone.
 */
class AssetBytesStore {
  private readonly entries = new Map<string, Entry>();
  private readonly listeners = new Set<() => void>();
  private states: ReadonlyMap<string, AssetBytes> = new Map();

  constructor(private readonly transport: Transport) {}

  readonly subscribe = (onChange: () => void): (() => void) => {
    this.listeners.add(onChange);
    return () => this.listeners.delete(onChange);
  };

  readonly snapshot = (): ReadonlyMap<string, AssetBytes> => this.states;

  private publish(path: string, state: AssetBytes | null): void {
    const next = new Map(this.states);
    if (state === null) next.delete(path);
    else next.set(path, state);
    this.states = next;
    for (const listener of this.listeners) listener();
  }

  /** Hold `path`'s bytes, fetching them on the first hold. */
  acquire(path: string): () => void {
    let entry = this.entries.get(path);
    if (!entry) {
      const created: Entry = {
        refs: 0,
        cancellation: createCancellation(`asset bytes ${path}`),
      };
      this.entries.set(path, created);
      entry = created;
      void this.load(path, created);
    }
    entry.refs += 1;
    const held = entry;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      held.refs -= 1;
      // Deferred a microtask: a reader that lets go and takes the same path
      // straight back (a remount) keeps the bytes.
      queueMicrotask(() => {
        if (held.refs > 0 || this.entries.get(path) !== held) return;
        this.entries.delete(path);
        held.cancellation.cancel();
        if (this.states.has(path)) this.publish(path, null);
      });
    };
  }

  private async load(path: string, entry: Entry): Promise<void> {
    // The GET is an asset load, not a raw read of the app's API (as
    // `assetFetchOver` registers it).
    allowAssetRoute(path);
    let next: AssetBytes;
    try {
      const res = await this.transport.fetch(path, {
        signal: entry.cancellation.signal,
      });
      next = res.ok
        ? { kind: "ready", bytes: await res.arrayBuffer() }
        : {
            kind: "error",
            message: (await res.text()) || `HTTP ${res.status}`,
            status: res.status,
          };
    } catch (err) {
      if (entry.cancellation.signal.aborted) return;
      next = {
        kind: "error",
        message: err instanceof Error ? err.message : String(err),
      };
    }
    if (this.entries.get(path) !== entry) return;
    this.publish(path, next);
  }
}

const assetBytesStores = transportScoped(
  (transport) => new AssetBytesStore(transport),
);

/**
 * `asset`'s bytes, fetched over the subtree's transport (the page's own
 * server, or an in-browser one no URL reaches) and shared by every reader of
 * the same asset while any holds it; `null` reads nothing (`loading`) — hooks
 * cannot be conditional. `unavailable` for a route that needs the computer
 * when none is behind the transport. An asset is what its route serves at
 * the time: a reader of a file that changes reads a live value instead.
 */
export function useAssetBytes(asset: AssetPath | null): AssetBytes {
  const transport = useTransport();
  const store = assetBytesStores.of(transport);
  const states = useSyncExternalStore(
    store.subscribe,
    store.snapshot,
    store.snapshot,
  );
  const blocked =
    asset !== null && asset.needsMachine !== null && !transport.machine
      ? asset.needsMachine
      : null;
  const path = asset === null || blocked !== null ? null : asset[ASSET_PATH];
  useEffect(() => {
    if (path === null) return;
    return store.acquire(path);
  }, [store, path]);
  if (blocked !== null) {
    return { kind: "unavailable", message: unavailableMessage(blocked) };
  }
  if (path === null) return LOADING;
  return states.get(path) ?? LOADING;
}
