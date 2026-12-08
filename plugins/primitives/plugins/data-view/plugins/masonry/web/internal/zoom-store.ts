import { useCallback, useSyncExternalStore } from "react";
import { clampZoom } from "../../core";

/**
 * The zoom a gesture is setting, before it is saved.
 *
 * A zoom is saved in the view's config row (`options.zoom`), and a config
 * write re-renders every reader of the surface's model. A pinch or a
 * ⌘-scroll moves the zoom every frame, so the frames go here instead — one
 * value per view instance (`<storageKey>/<viewId>`, the view's `keep`) that
 * only that view and its Thumbnail size setting read — and the config is
 * written ONCE, when the gesture has rested for {@link SAVE_AFTER_MS}. The
 * write is optimistic, so the entry is dropped in the same turn: from then
 * on the config row is the one source again.
 */

/** How long a gesture rests before its zoom is saved. */
const SAVE_AFTER_MS = 400;

interface Entry {
  zoom: number;
  save: (zoom: number) => void;
  timer: ReturnType<typeof setTimeout>;
}

const entries = new Map<string, Entry>();
const listeners = new Map<string, Set<() => void>>();

function notify(key: string): void {
  for (const l of listeners.get(key) ?? []) l();
}

/**
 * Set view `key`'s zoom now (clamped); `save` writes it to the view's config
 * once the gesture rests — the latest writer's `save` wins.
 */
export function setLiveZoom(
  key: string,
  zoom: number,
  save: (zoom: number) => void,
): void {
  // Whole px: the saved value is the one drawn, so saving moves nothing.
  const z = Math.round(clampZoom(zoom));
  const prev = entries.get(key);
  if (prev) clearTimeout(prev.timer);
  if (prev?.zoom === z) {
    prev.save = save;
    prev.timer = setTimeout(() => flush(key), SAVE_AFTER_MS);
    return;
  }
  entries.set(key, {
    zoom: z,
    save,
    timer: setTimeout(() => flush(key), SAVE_AFTER_MS),
  });
  notify(key);
}

/** Save view `key`'s pending zoom now (a view unmounting mid-gesture). */
export function flushLiveZoom(key: string): void {
  const e = entries.get(key);
  if (!e) return;
  clearTimeout(e.timer);
  flush(key);
}

function flush(key: string): void {
  const e = entries.get(key);
  if (!e) return;
  e.save(e.zoom);
  entries.delete(key);
  notify(key);
}

/** The zoom a gesture holds for view `key` right now, else `undefined`. */
export function liveZoomOf(key: string): number | undefined {
  return entries.get(key)?.zoom;
}

/** Subscribe to view `key`'s live zoom. */
export function subscribeLiveZoom(
  key: string,
  listener: () => void,
): () => void {
  let set = listeners.get(key);
  if (!set) {
    set = new Set();
    listeners.set(key, set);
  }
  set.add(listener);
  return () => {
    set.delete(listener);
    if (set.size === 0) listeners.delete(key);
  };
}

/** View `key`'s live zoom, read in render (`undefined` while none is pending). */
export function useLiveZoom(key: string): number | undefined {
  const subscribe = useCallback(
    (l: () => void) => subscribeLiveZoom(key, l),
    [key],
  );
  const read = () => liveZoomOf(key);
  // A static render has no gesture in flight: the same answer (none).
  return useSyncExternalStore(subscribe, read, read);
}
