import { describe, expect, it } from "bun:test";
import {
  installPaintedFrames,
  type PaintedFramesScope,
} from "./painted-frames";

/**
 * A page with an event loop of its own: tasks, animation frames and a
 * rendering step whose ResizeObserver callbacks the test delivers, each
 * followed by its microtask checkpoint (as the browser does). `layout` is
 * what a read sees; `paint()` records what the step painted.
 */
function page() {
  const tasks: (() => void)[] = [];
  let frames: FrameRequestCallback[] = [];
  const observers: FakeObserver[] = [];
  const layout = { top: 0 };
  const painted: number[] = [];

  class FakeObserver {
    observed = false;
    constructor(readonly cb: ResizeObserverCallback) {
      observers.push(this);
    }
    observe(): void {
      this.observed = true;
    }
    unobserve(): void {
      this.observed = false;
    }
    disconnect(): void {
      this.observed = false;
    }
  }
  class FakeChannel {
    port1 = { onmessage: null as null | (() => void), close() {} };
    port2 = {
      postMessage: () => tasks.push(() => this.port1.onmessage?.()),
    };
  }
  const scope = {
    ResizeObserver: FakeObserver as unknown as typeof ResizeObserver,
    MessageChannel: FakeChannel as unknown as typeof MessageChannel,
    requestAnimationFrame: (cb: FrameRequestCallback) => frames.push(cb),
    queueMicrotask: (cb: () => void) => queueMicrotask(cb),
    document: { documentElement: {} } as Document,
  } satisfies PaintedFramesScope;
  const checkpoint = () => new Promise<void>((r) => setTimeout(r, 0));

  return {
    scope,
    layout,
    painted,
    task(fn: () => void) {
      tasks.push(fn);
    },
    /** One rendering step: animation frames, then every observed observer's
     * callback (each with its checkpoint) and `during` ones the app runs,
     * then the paint. */
    async step(during: (() => void)[] = []) {
      const run = frames;
      frames = [];
      for (const cb of run) cb(0);
      await checkpoint();
      const app = during.map((fn) => new scope.ResizeObserver(() => fn()));
      for (const o of observers)
        if (o.observed || app.includes(o as unknown as ResizeObserver)) {
          o.cb([], o as unknown as ResizeObserver);
          await checkpoint();
        }
      painted.push(layout.top);
    },
    /** Run the queued tasks, in order. */
    async tasks() {
      while (tasks.length > 0) {
        tasks.shift()!();
        await checkpoint();
      }
    },
  };
}

describe("painted frames", () => {
  // The step paints the scroll owner's corrected layout (40); a React
  // commit's task, queued before the frame, runs after the paint and before
  // any task the frame posts, and lays out what is never painted (75).
  async function commitBetweenPaintAndRead(p: ReturnType<typeof page>) {
    p.layout.top = 100; // committed, before the owner's correction
    p.task(() => (p.layout.top = 75)); // the next commit, already queued
    await p.step([() => (p.layout.top = 40)]); // the after-layout phase
    await p.tasks();
  }

  it("a read in a task posted from the frame (what afterPaint did) sees a layout never painted", async () => {
    const p = page();
    const reads: number[] = [];
    p.scope.requestAnimationFrame(() => {
      const channel = new p.scope.MessageChannel();
      channel.port1.onmessage = () => reads.push(p.layout.top);
      channel.port2.postMessage(null);
    });
    await commitBetweenPaintAndRead(p);
    expect(p.painted).toEqual([40]);
    expect(reads).toEqual([75]);
  });

  it("hands over the frame as painted, whatever ran between the paint and the hand-over", async () => {
    const p = page();
    const watch = installPaintedFrames(p.scope);
    const frames: number[] = [];
    watch.watch(
      () => p.layout.top,
      (top) => frames.push(top),
    );
    await commitBetweenPaintAndRead(p);
    expect(p.painted).toEqual([40]);
    expect(frames).toEqual([40]);
    watch.uninstall();
  });

  it("measures after the step's last callback and the microtasks it queued", async () => {
    const p = page();
    const watch = installPaintedFrames(p.scope);
    const frames: number[] = [];
    watch.watch(
      () => p.layout.top,
      (top) => frames.push(top),
    );
    await p.step([
      () => (p.layout.top = 10),
      // A library's observer committing from a microtask of its callback.
      () => queueMicrotask(() => (p.layout.top = 20)),
    ]);
    await p.tasks();
    expect(frames).toEqual(p.painted);
    expect(frames).toEqual([20]);
    watch.uninstall();
  });

  it("measures a step with no other delivery, frame after frame, until stopped", async () => {
    const p = page();
    const watch = installPaintedFrames(p.scope);
    const frames: number[] = [];
    const stop = watch.watch(
      () => p.layout.top,
      (top) => frames.push(top),
    );
    for (const top of [1, 2, 3]) {
      p.layout.top = top;
      await p.step();
      await p.tasks();
    }
    stop();
    p.layout.top = 4;
    await p.step();
    await p.tasks();
    expect(frames).toEqual([1, 2, 3]);
    watch.uninstall();
  });

  it("a watch started inside a step begins with the next step", async () => {
    const p = page();
    const watch = installPaintedFrames(p.scope);
    const frames: number[] = [];
    p.layout.top = 1;
    await p.step([
      () => {
        watch.watch(
          () => p.layout.top,
          (top) => frames.push(top),
        );
      },
    ]);
    await p.tasks();
    expect(frames).toEqual([]);
    p.layout.top = 2;
    await p.step();
    await p.tasks();
    expect(frames).toEqual([2]);
    watch.uninstall();
  });

  it("opens no message port until something watches", () => {
    const p = page();
    let opened = 0;
    const Channel = p.scope.MessageChannel;
    p.scope.MessageChannel =
      class extends (Channel as unknown as new () => MessageChannel) {
        constructor() {
          super();
          opened++;
        }
      } as unknown as typeof MessageChannel;
    const watch = installPaintedFrames(p.scope);
    expect(opened).toBe(0);
    watch.uninstall();
  });
});
