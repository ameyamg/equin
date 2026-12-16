import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createReaderWindow, READER_SETTLE_MS } from "../reader-input";

/** Frames run only when the test says a rendering update happens. */
let frames: Array<FrameRequestCallback | null> = [];
const realRaf = window.requestAnimationFrame;
const realCaf = window.cancelAnimationFrame;

function renderingUpdate(): void {
  const due = frames;
  frames = [];
  for (const cb of due) cb?.(performance.now());
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  frames = [];
  window.requestAnimationFrame = (cb) => frames.push(cb);
  window.cancelAnimationFrame = (id) => {
    frames[id - 1] = null;
  };
});

afterEach(() => {
  vi.useRealTimers();
  window.requestAnimationFrame = realRaf;
  window.cancelAnimationFrame = realCaf;
});

describe("createReaderWindow", () => {
  it("stays open past READER_SETTLE_MS until a rendering update has run (a 400 ms frame)", () => {
    const closed = vi.fn();
    const w = createReaderWindow(closed);
    expect(w.open).toBe(false);
    w.arm();
    vi.advanceTimersByTime(400);
    // WebKit: the wheel's scroll event comes at this late update, before its
    // animation-frame callbacks — still the reader's.
    expect(w.open).toBe(true);
    renderingUpdate();
    expect(w.open).toBe(false);
    expect(closed).toHaveBeenCalledOnce();
  });

  it("does not close on a frame before READER_SETTLE_MS has passed", () => {
    const w = createReaderWindow();
    w.arm();
    renderingUpdate();
    vi.advanceTimersByTime(READER_SETTLE_MS - 1);
    renderingUpdate();
    expect(w.open).toBe(true);
    vi.advanceTimersByTime(1);
    renderingUpdate();
    expect(w.open).toBe(false);
  });

  it("arming again (momentum, another notch) starts the window over", () => {
    const closed = vi.fn();
    const w = createReaderWindow(closed);
    w.arm();
    vi.advanceTimersByTime(READER_SETTLE_MS);
    w.arm();
    renderingUpdate();
    expect(w.open).toBe(true);
    vi.advanceTimersByTime(READER_SETTLE_MS);
    renderingUpdate();
    expect(w.open).toBe(false);
    expect(closed).toHaveBeenCalledOnce();
  });

  it("reset closes at once, without onClose", () => {
    const closed = vi.fn();
    const w = createReaderWindow(closed);
    w.arm();
    w.reset();
    expect(w.open).toBe(false);
    vi.advanceTimersByTime(1000);
    renderingUpdate();
    expect(closed).not.toHaveBeenCalled();
  });

  it("settle schedules the close without opening: onClose after the next update past READER_SETTLE_MS", () => {
    const closed = vi.fn();
    const w = createReaderWindow(closed);
    w.settle();
    expect(w.open).toBe(false);
    vi.advanceTimersByTime(READER_SETTLE_MS);
    expect(closed).not.toHaveBeenCalled();
    renderingUpdate();
    expect(closed).toHaveBeenCalledOnce();
  });
});
