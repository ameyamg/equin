/**
 * The shared playback's writes and read against a real Postgres: the row made
 * on the first write, a duplicate Next that is no second step, the queue
 * running out pausing the playing page, and the served window.
 *
 * Needs the migration `./equin build` generates from `tables.ts`, and the
 * running embedded cluster (`createMigratedTestDb` throws when it is down).
 *
 * Run: `./equin test plugins/apps/plugins/jukebox/plugins/player/server`
 */

import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import { sql } from "drizzle-orm";
import { type TestDb } from "@plugins/database/plugins/db-test-fixture/server/testing";
import { createMigratedTestDb } from "@plugins/database/plugins/db-test-fixture/plugins/migrated/server/testing";
import type { QueueSong } from "../../core";
import { WINDOW_BEFORE } from "../../core/internal/schema";
import {
  loadPlayback,
  writePageGone,
  writePlayerOp,
  writeQueueOp,
} from "./playback";

const song = (n: number): QueueSong => ({
  id: `jsong-${n}`,
  title: `Song ${n}`,
  artist: null,
  youtubeId: `vid${n}`.padEnd(11, "x"),
});
const songs = (n: number) => Array.from({ length: n }, (_, i) => song(i + 1));

let t: TestDb;

beforeAll(async () => {
  t = await createMigratedTestDb({ prefix: "jukebox_playback_test" });
});

afterAll(async () => {
  await t?.drop();
});

beforeEach(async () => {
  // A DELETE, never a TRUNCATE (a new file is a schema change for the pool).
  await t.db.execute(sql`DELETE FROM jukebox_playback`);
});

describe("the shared playback", () => {
  test("nothing played yet reads as the empty queue", async () => {
    const p = await loadPlayback(t.db);
    expect(p.queue.total).toBe(0);
    expect(p.queue.index).toBe(-1);
    expect(p.active).toBeNull();
  });

  test("a play-list makes the row; a duplicate Next is no second step", async () => {
    const started = await writeQueueOp(t.db, {
      pageId: "a",
      autoplay: true,
      op: {
        kind: "play-list",
        songs: songs(3),
        start: 0,
        source: { name: "Electro", href: "/jukebox/tag/t1" },
      },
    });
    expect(started.outcome).toBe("moved");
    expect(started.watermark).not.toBeNull();

    const next = {
      pageId: "a",
      autoplay: true,
      op: { kind: "next", from: 0 },
    } as const;
    expect((await writeQueueOp(t.db, next)).outcome).toBe("moved");
    const again = await writeQueueOp(t.db, { ...next, pageId: "b" });
    expect(again).toEqual({ outcome: "unchanged", watermark: null });

    const p = await loadPlayback(t.db);
    expect(p.queue.index).toBe(1);
    expect(p.queue.source).toEqual({
      name: "Electro",
      href: "/jukebox/tag/t1",
    });
    expect(p.revision).toBe(2);
  });

  test("the queue running out pauses the page playing it", async () => {
    await writeQueueOp(t.db, {
      pageId: "a",
      autoplay: false,
      op: { kind: "play-list", songs: songs(1), start: 0, source: null },
    });
    await writePlayerOp(
      t.db,
      {
        pageId: "a",
        op: {
          kind: "report",
          device: "Chrome on macOS",
          playing: true,
          key: 0,
          seconds: 0,
          duration: null,
        },
      },
      1_000,
    );
    const end = await writeQueueOp(t.db, {
      pageId: "b",
      autoplay: false,
      op: { kind: "next", from: 0 },
    });
    expect(end.outcome).toBe("end");
    const p = await loadPlayback(t.db);
    expect(p.active).toMatchObject({
      pageId: "a",
      playing: false,
      changedBy: "b",
    });
  });

  test("another page pauses the active page; a stale pause report changes nothing", async () => {
    await writePlayerOp(
      t.db,
      {
        pageId: "a",
        op: {
          kind: "report",
          device: "d",
          playing: true,
          key: null,
          seconds: 5,
          duration: null,
        },
      },
      1_000,
    );
    const stale = await writePlayerOp(
      t.db,
      {
        pageId: "b",
        op: {
          kind: "report",
          device: "d",
          playing: false,
          key: null,
          seconds: 0,
          duration: null,
        },
      },
      1_500,
    );
    expect(stale.watermark).toBeNull();
    await writePlayerOp(
      t.db,
      { pageId: "b", op: { kind: "set-playing", playing: false } },
      3_000,
    );
    const p = await loadPlayback(t.db);
    expect(p.active).toMatchObject({
      pageId: "a",
      playing: false,
      changedBy: "b",
      position: { seconds: 7, at: 3_000 },
    });
  });

  test("the playing page gone marks it paused; another page gone changes nothing", async () => {
    await writePlayerOp(
      t.db,
      {
        pageId: "a",
        op: {
          kind: "report",
          device: "d",
          playing: true,
          key: null,
          seconds: 5,
          duration: null,
        },
      },
      1_000,
    );
    expect((await writePageGone(t.db, "b", 2_000)).watermark).toBeNull();
    expect((await writePageGone(t.db, "a", 3_000)).watermark).not.toBeNull();
    const p = await loadPlayback(t.db);
    expect(p.active).toMatchObject({
      pageId: "a",
      playing: false,
      changedBy: "server",
      position: { seconds: 7, at: 3_000 },
    });
  });

  test("a long queue is served as a window around its song", async () => {
    await writeQueueOp(t.db, {
      pageId: "a",
      autoplay: true,
      op: { kind: "play-list", songs: songs(1000), start: 600, source: null },
    });
    const p = await loadPlayback(t.db);
    expect(p.queue.total).toBe(1000);
    expect(p.queue.offset).toBe(600 - WINDOW_BEFORE);
    expect(p.queue.entries[p.queue.index - p.queue.offset]?.song.id).toBe(
      "jsong-601",
    );
  });
});
