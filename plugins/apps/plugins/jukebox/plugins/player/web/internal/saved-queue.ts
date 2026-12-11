import { z } from "zod";
import { defineStore } from "@plugins/primitives/plugins/dom/plugins/web-storage/web";
import { EMPTY_QUEUE, type QueueState } from "../../core";

/**
 * The last queue this browser played, kept across page loads, so the Jukebox
 * always has music to offer: the music button's panel resumes it, and the
 * player bar shows it, after a reload or in a new tab.
 *
 * A queue started from a whole library is thousands of songs; only a window
 * around the song playing is kept ({@link KEEP_BEFORE} before it,
 * {@link KEEP_AFTER} from it on), so the entry stays far under its cap.
 */

const KEEP_BEFORE = 50;
const KEEP_AFTER = 250;

const SavedSongSchema = z.object({
  id: z.string(),
  title: z.string(),
  artist: z.string().nullable(),
  youtubeId: z.string(),
});

const SavedQueueSchema = z.object({
  entries: z
    .array(z.object({ song: SavedSongSchema, refused: z.boolean() }))
    .min(1)
    .max(KEEP_BEFORE + KEEP_AFTER),
  index: z.number().int().nonnegative(),
  scope: z.string().nullable(),
  mix: z.object({ seed: SavedSongSchema }).nullable(),
});
type SavedQueue = z.infer<typeof SavedQueueSchema>;

const savedQueueStore = defineStore({
  owner: "apps.jukebox.queue",
  pageWide: {
    reason:
      "the page's one Jukebox queue (player/web/internal/store.ts) is page-global, outliving the app's views",
  },
  label: "Jukebox last queue",
  area: "local",
  cap: "128 KB",
  ttl: Infinity,
  whenFull: "evict-oldest",
  schema: SavedQueueSchema,
});

const ID = "last";

/** The last queue played in this browser, or the empty queue when none was. */
export function readSavedQueue(): QueueState {
  const read = savedQueueStore.read(ID);
  if (read.kind !== "value") return EMPTY_QUEUE;
  const saved = read.value;
  if (saved.index >= saved.entries.length) return EMPTY_QUEUE;
  return {
    entries: saved.entries.map((e, key) => ({ ...e, key })),
    index: saved.index,
    scope: saved.scope,
    mix: saved.mix,
    nextKey: saved.entries.length,
  };
}

/**
 * Keep `queue` as the last one played. An empty queue is never kept (there is
 * no way to clear the queue; it only starts empty). A refused write is
 * announced by the store itself.
 */
export function saveQueue(queue: QueueState): void {
  if (queue.index < 0 || queue.entries.length === 0) return;
  const from = Math.max(0, queue.index - KEEP_BEFORE);
  const to = Math.min(queue.entries.length, queue.index + KEEP_AFTER);
  const saved: SavedQueue = {
    entries: queue.entries
      .slice(from, to)
      .map((e) => ({ song: e.song, refused: e.refused })),
    index: queue.index - from,
    scope: queue.scope,
    mix: queue.mix,
  };
  savedQueueStore.write(ID, saved);
}
