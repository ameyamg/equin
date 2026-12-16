/**
 * What {@link installPaintedFrames} uses of the page, passed in: the
 * installer imports nothing and closes over no module binding, so an e2e
 * script injects THE SAME function into a page (its text, as an init script)
 * — one implementation of "what was painted" for the app and its tests.
 */
export interface PaintedFramesScope {
  ResizeObserver: typeof ResizeObserver;
  MessageChannel: typeof MessageChannel;
  requestAnimationFrame(cb: FrameRequestCallback): number;
  queueMicrotask(cb: () => void): void;
  document: Document;
}

export interface PaintedFrames {
  /**
   * Hand `onFrame` every painted frame, from the next rendering step on,
   * until the returned stop is called.
   *
   * `measure` reads the frame INSIDE its rendering step, after layout and
   * before paint: in a microtask after each `ResizeObserver` callback of the
   * step (the after-layout phase, its writes, every library's observer), so
   * the value of the last one is the layout the browser paints. It may run
   * several times a step: it must only read. `onFrame` gets that last value
   * in a task after the step — whatever ran since (a React commit, a timer)
   * is not in it. Read nothing in `onFrame`: what it would read is the page
   * now, which may never be painted.
   */
  watch<T>(measure: () => T, onFrame: (painted: T) => void): () => void;
  /** Restore the page's `ResizeObserver` (tests). */
  uninstall(): void;
}

/**
 * Install the painted-frame watch on a page: replace its `ResizeObserver` so
 * every callback — the app's, a library's — is followed by the watch's
 * measure, and keep one observer of its own that a fresh observation of the
 * root delivers in each watched step (so a step with no other delivery is
 * measured too).
 *
 * Why inside the step: a task queued from the frame's animation callback
 * (what `afterPaint` was) runs after the paint but not necessarily FIRST — a
 * React commit (a scheduler task) or a timer can run before it, and the read
 * then forces a layout never painted (follower.ts saw single frames 25 px
 * short, task-1797414826-1vu7pb). After the step's last callback no script
 * runs before paint.
 *
 * Not covered: a microtask CHAINED after the step's last callback (queued by
 * another microtask, two awaits deep — floating-ui's `computePosition` chain
 * positions a popup so) runs after the measure; what it changes is painted
 * unmeasured unless it resizes an observed element (a further delivery, and
 * so a further measure).
 */
export function installPaintedFrames(scope: PaintedFramesScope): PaintedFrames {
  interface Watcher {
    measure: () => unknown;
    onFrame: (painted: unknown) => void;
    live: boolean;
    /** Measured in the step running now. */
    measured: boolean;
    /** Its measure threw in the step running now (already reported). */
    threw: boolean;
    value: unknown;
  }
  const Native = scope.ResizeObserver;
  const live = new Set<Watcher>();
  /** The watchers measured in the step running now (armed by its frame). */
  let stepping: Watcher[] = [];
  let measureQueued = false;
  let frameRequested = false;
  /** A step was armed and its frames not handed over yet. */
  let awaiting = false;

  const measureAll = (): void => {
    measureQueued = false;
    const errors: unknown[] = [];
    for (const w of stepping) {
      if (!w.live) continue;
      try {
        w.value = w.measure();
        w.measured = true;
      } catch (err) {
        w.threw = true;
        errors.push(err);
      }
    }
    if (errors.length === 1) throw errors[0];
    if (errors.length > 1)
      throw new AggregateError(errors, "watchPaintedFrames: measures threw");
  };
  // A microtask queued when the callback returns: after the microtasks the
  // callback queued itself (a library's commit, the after-layout phase's
  // drain), before the browser gathers the next broadcast or paints.
  const afterCallback = (): void => {
    if (stepping.length === 0 || measureQueued) return;
    measureQueued = true;
    scope.queueMicrotask(measureAll);
  };

  class PaintedFramesResizeObserver extends Native {
    constructor(callback: ResizeObserverCallback) {
      super((entries, observer) => {
        try {
          callback.call(observer, entries, observer);
        } finally {
          afterCallback();
        }
      });
    }
  }
  scope.ResizeObserver = PaintedFramesResizeObserver;

  // The watch's own delivery: observed afresh in the frame's animation
  // callback, so the step delivers it after its layout.
  const arm = new Native(afterCallback);
  // Opened at the first watch, never at install: importing the barrel (a
  // check evaluating it under bun) holds no port.
  let channel: MessageChannel | null = null;
  const handOver = (): void => {
    const done = stepping;
    stepping = [];
    awaiting = false;
    arm.disconnect();
    const errors: unknown[] = [];
    for (const w of done) {
      if (!w.live) continue;
      const threw = w.threw;
      w.threw = false;
      // Its measure's error was thrown in the step: nothing to hand over.
      if (!w.measured && threw) continue;
      if (!w.measured) {
        errors.push(
          new Error(
            "watchPaintedFrames: a rendering step ran no ResizeObserver callback, though the root was observed afresh in its animation frame",
          ),
        );
        continue;
      }
      w.measured = false;
      const value = w.value;
      w.value = undefined;
      try {
        w.onFrame(value);
      } catch (err) {
        errors.push(err);
      }
    }
    requestFrame();
    if (errors.length === 1) throw errors[0];
    if (errors.length > 1)
      throw new AggregateError(errors, "watchPaintedFrames: frames threw");
  };
  const armFrame = (): void => {
    frameRequested = false;
    // The last step's task has not run yet (the browser rendered again
    // first): it requests the next frame when it has.
    if (awaiting || live.size === 0) return;
    awaiting = true;
    stepping = [...live];
    arm.observe(scope.document.documentElement);
    // A task posted now runs after this frame's rendering step.
    if (channel === null) {
      channel = new scope.MessageChannel();
      channel.port1.onmessage = handOver;
    }
    channel.port2.postMessage(null);
  };
  const requestFrame = (): void => {
    if (frameRequested || live.size === 0) return;
    frameRequested = true;
    scope.requestAnimationFrame(armFrame);
  };

  return {
    watch<T>(measure: () => T, onFrame: (painted: T) => void): () => void {
      const w: Watcher = {
        measure,
        onFrame: onFrame as (painted: unknown) => void,
        live: true,
        measured: false,
        threw: false,
        value: undefined,
      };
      live.add(w);
      // A watch started mid-step (inside a callback) begins with the next
      // step: armFrame copies `live` only in an animation frame.
      requestFrame();
      return () => {
        w.live = false;
        live.delete(w);
      };
    },
    uninstall() {
      scope.ResizeObserver = Native;
      arm.disconnect();
      channel?.port1.close();
      live.clear();
    },
  };
}
