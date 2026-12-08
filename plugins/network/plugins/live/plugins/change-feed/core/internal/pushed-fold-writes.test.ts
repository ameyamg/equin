import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  test,
} from "bun:test";
import {
  notePushedFoldWrite,
  PUSHED_FOLD_WINDOW_MS,
  PUSHED_FOLD_WRITE_BUDGET,
  pushedFoldWriteHotSink,
  resetPushedFoldWatches,
  watchPushedFold,
  type PushedFoldWriteHot,
} from "./pushed-fold-writes";

const emitted: PushedFoldWriteHot[] = [];
beforeAll(() => {
  pushedFoldWriteHotSink.register((r) => {
    emitted.push(r);
  });
});
afterAll(() => {
  pushedFoldWriteHotSink.register(null);
});

afterEach(() => {
  resetPushedFoldWatches();
  emitted.length = 0;
});

describe("pushed-fold write watch", () => {
  test("a watched side table written past its budget in one window is reported once", () => {
    watchPushedFold({ table: "x_ext_p", collection: "b" });
    watchPushedFold({ table: "x_ext_p", collection: "a" });
    for (let i = 0; i < PUSHED_FOLD_WRITE_BUDGET; i++)
      notePushedFoldWrite("x_ext_p", 1_000 + i);
    expect(emitted).toEqual([]);
    notePushedFoldWrite("x_ext_p", 2_000);
    notePushedFoldWrite("x_ext_p", 2_001);
    expect(emitted).toEqual([
      {
        table: "x_ext_p",
        collections: ["a", "b"],
        budget: PUSHED_FOLD_WRITE_BUDGET,
        windowMs: PUSHED_FOLD_WINDOW_MS,
      },
    ]);
  });

  test("writes spread over more than a window, and unwatched tables, report nothing", () => {
    watchPushedFold({ table: "x_ext_p", collection: "a" });
    const step = PUSHED_FOLD_WINDOW_MS / PUSHED_FOLD_WRITE_BUDGET + 1;
    for (let i = 0; i < 3 * PUSHED_FOLD_WRITE_BUDGET; i++) {
      notePushedFoldWrite("x_ext_p", i * step);
      notePushedFoldWrite("x_ext_other", i);
    }
    expect(emitted).toEqual([]);
  });

  test("a table still hot a window later is reported again", () => {
    watchPushedFold({ table: "x_ext_p", collection: "a" });
    for (let i = 0; i <= PUSHED_FOLD_WRITE_BUDGET; i++)
      notePushedFoldWrite("x_ext_p", i);
    const later = PUSHED_FOLD_WINDOW_MS + 100;
    for (let i = 0; i <= PUSHED_FOLD_WRITE_BUDGET; i++)
      notePushedFoldWrite("x_ext_p", later + i);
    expect(emitted).toHaveLength(2);
  });
});
