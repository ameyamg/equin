/**
 * Run `read` once the current frame has been rendered: in a task queued now
 * (call it from an animation-frame callback), which runs after that frame's
 * rendering step — its other animation callbacks, its layout, its
 * after-layout phase (`afterLayout`: every read, then every write they
 * returned, such as a scroll owner's correction) and its paint — and before
 * the next frame advances any animation. So it sees the frame as it was
 * painted, and its reads force nothing (layout is clean).
 *
 * For a watcher judging what the user SAW. Not `afterLayout`: that phase runs
 * every read before any write, so a read there sees the frame before the
 * phase's own corrections — a state never painted (the pressed-element watch
 * filed a Mail header "moved −57 px" that was painted still,
 * task-1797374169-4kx109). Not `requestAnimationFrame` either: a read there
 * forces layout before that frame's later callbacks and after-layout writes.
 *
 * Under jsdom (no rendering step) it runs at once, as `afterLayout` does.
 */
export function afterPaint(read: () => void): () => void {
  if (atOnce) {
    read();
    return noop;
  }
  let live = true;
  const channel = new MessageChannel();
  channel.port1.onmessage = () => {
    channel.port1.close();
    if (live) read();
  };
  channel.port2.postMessage(null);
  return () => {
    live = false;
    channel.port1.close();
  };
}

const atOnce =
  typeof navigator !== "undefined" && navigator.userAgent.includes("jsdom");

const noop = (): void => undefined;
