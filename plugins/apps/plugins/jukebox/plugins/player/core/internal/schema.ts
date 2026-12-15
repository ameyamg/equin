import { z } from "zod";
import { cappedList } from "@plugins/packages/plugins/list-bound/core";
import type { QueueSong, QueueSource, QueueState } from "./queue";

// The shapes the shared playback is stored, served and written in: the
// queue (the reducer's `QueueState`), the page making sound, and the ops.

/** The most entries a queue holds: a whole-library shuffle is ~3.5k today. */
export const QUEUE_MAX = 10_000;

export const QueueSongSchema = z.object({
  id: z.string(),
  title: z.string(),
  artist: z.string().nullable(),
  youtubeId: z.string(),
}) satisfies z.ZodType<QueueSong>;

export const QueueSourceSchema = z.object({
  name: z.string(),
  href: z.string().nullable(),
}) satisfies z.ZodType<QueueSource>;

export const QueueEntrySchema = z.object({
  key: z.number().int().nonnegative(),
  song: QueueSongSchema,
  refused: z.boolean(),
});

export const QueueStateSchema = z.object({
  entries: cappedList(QueueEntrySchema, { max: QUEUE_MAX }),
  index: z.number().int().min(-1),
  source: QueueSourceSchema.nullable(),
  mix: z.object({ seed: QueueSongSchema }).nullable(),
  nextKey: z.number().int().nonnegative(),
}) satisfies z.ZodType<QueueState>;

/**
 * The page making the Jukebox's sound — one at a time, for every tab and
 * device — as it last reported itself.
 */
export const ActivePlayerSchema = z.object({
  /** The page's tab id (`tab-id`). */
  pageId: z.string().min(1),
  /** Where it plays, in words ("Chrome on macOS"). */
  device: z.string(),
  playing: z.boolean(),
  /**
   * Where the song was at `at` (epoch ms, the server's clock): `key` is the
   * queue entry it played (null in the Mix or with nothing queued). A page
   * taking over starts there, plus the time since when it was playing.
   */
  position: z.object({
    key: z.number().int().nullable(),
    seconds: z.number().nonnegative(),
    at: z.number(),
    /**
     * The song's length in seconds, null while the page did not know it yet
     * (its video still loading) — and in a record written before the length
     * was reported, until that page next reports.
     */
    duration: z.number().positive().nullable().default(null),
  }),
  /** The page that wrote `playing` last: a page never follows its own write. */
  changedBy: z.string().min(1),
});
export type ActivePlayer = z.infer<typeof ActivePlayerSchema>;

/** Entries served before the current one, and from it on. */
export const WINDOW_BEFORE = 50;
export const WINDOW_AFTER = 250;

/**
 * The shared playback as every page reads it: a window of the queue around
 * the entry playing (a whole-library queue never ships whole on a skip), and
 * the page making sound.
 */
export const PlaybackSchema = z.object({
  /** Moves on every write, so every write changes the value. */
  revision: z.number().int(),
  queue: z.object({
    entries: cappedList(QueueEntrySchema, {
      max: WINDOW_BEFORE + WINDOW_AFTER,
    }),
    /** The queue index of `entries[0]`. */
    offset: z.number().int().nonnegative(),
    /** How many entries the whole queue holds. */
    total: z.number().int().nonnegative(),
    /** The queue index playing (or held paused); -1 while the queue is empty. */
    index: z.number().int().min(-1),
    source: QueueSourceSchema.nullable(),
    mix: z.object({ seed: QueueSongSchema }).nullable(),
  }),
  active: ActivePlayerSchema.nullable(),
});
export type Playback = z.infer<typeof PlaybackSchema>;
export type QueueWindow = Playback["queue"];

/** A move of the queue, as the server applies it (`applyQueueOp`). */
export const QueueOpSchema = z.discriminatedUnion("kind", [
  /** The queue becomes `songs`, from `start`, "Playing from `source`". */
  z.object({
    kind: z.literal("play-list"),
    songs: cappedList(QueueSongSchema, { max: QUEUE_MAX }).min(1),
    start: z.number().int().nonnegative(),
    source: QueueSourceSchema.nullable(),
  }),
  /** Queue a song after the one playing (`next`) or at the end. */
  z.object({
    kind: z.literal("enqueue"),
    song: QueueSongSchema,
    where: z.enum(["next", "end"]),
  }),
  /**
   * Move on from entry `from` (Next, or it ended). Only from the entry still
   * playing: a second "ended" from another page, or a double click, is a
   * no-op, not a second step.
   */
  z.object({ kind: z.literal("next"), from: z.number().int() }),
  /** Back from entry `from` (the same guard as `next`). */
  z.object({ kind: z.literal("previous"), from: z.number().int() }),
  /** Play the entry `key` (a key no longer queued is a no-op). */
  z.object({ kind: z.literal("jump"), key: z.number().int() }),
  /** The player could not play entry `key`: marked, and moved past if playing. */
  z.object({ kind: z.literal("refused"), key: z.number().int() }),
]);
export type QueueOp = z.infer<typeof QueueOpSchema>;

/** What a queue op did: `end` — the queue ran out, the music stops. */
export const QueueOutcomeSchema = z.enum(["unchanged", "moved", "mix", "end"]);
export type QueueOutcome = z.infer<typeof QueueOutcomeSchema>;

/** What a page says about the playing page. */
export const PlayerOpSchema = z.discriminatedUnion("kind", [
  /**
   * The page playing the Jukebox says where it is (it plays, it paused, a new
   * song, a seek): it becomes the active page. A page not active reporting a
   * pause changes nothing.
   */
  z.object({
    kind: z.literal("report"),
    device: z.string(),
    playing: z.boolean(),
    key: z.number().int().nullable(),
    seconds: z.number().nonnegative(),
    /** The song's length in seconds; null while the video has not said. */
    duration: z.number().positive().nullable(),
  }),
  /** Another page pauses (or resumes) the active page. */
  z.object({ kind: z.literal("set-playing"), playing: z.boolean() }),
  /** The active page goes away (its music stopped, or the page closed). */
  z.object({
    kind: z.literal("release"),
    key: z.number().int().nullable(),
    seconds: z.number().nonnegative(),
    /** The song's length in seconds; null while the video has not said. */
    duration: z.number().positive().nullable(),
  }),
]);
export type PlayerOp = z.infer<typeof PlayerOpSchema>;
