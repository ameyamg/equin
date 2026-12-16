import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export {
  afterLayout,
  commitInPhase,
  observeInPhase,
  runAsAfterLayout,
  type AfterLayoutRead,
  type AfterLayoutSubject,
} from "./internal/after-layout";
export { afterPaint } from "./internal/after-paint";
export {
  watchMutations,
  type MutationChanges,
} from "./internal/watch-mutations";

export default {
  description:
    "Read layout where the browser already computed it: afterLayout(read) runs `read` once the current frame is styled and laid out, before it paints (a ResizeObserver delivery), batched with every other read of that frame — reads first, then the writes they return, then one React commit (flushSync) — so a layout or style read never forces a synchronous recalc on React's commit path, and a write never sits between two reads. runAsAfterLayout(fn, delivered) lets a ResizeObserver callback join the phase; commitInPhase(update) is its one way to commit before paint — whatever that commit resizes at or above the delivery (which the browser could only deliver a frame late, with a 'ResizeObserver loop' error) is answered in the same phase through the observer's onHeldBack, and its observation restarted at the next frame; observeInPhase(observer, el, onHeldBack?) starts and keeps an observation where the browser can deliver it — at once, or (a target the running delivery can no longer reach) at the next frame — and arms the root trigger with one started outside a phase, so its first callback shares the root's broadcast. A library's own observer (floating-ui's autoUpdate) is kept the same way: the page's ResizeObserver is replaced so its observe() joins the set. element-size and layout-host read through it. afterPaint(read) runs `read` in a task after the frame's rendering step (its after-layout writes and paint included): what a watcher judging what the user saw reads through (auto-scroll's pressed-element watch). watchMutations(target, init, onChange) is the one MutationObserver of app code: a delivery only holds its records, and onChange runs once per frame in the after-layout phase with every change since (\"overflow\" past 2,000 held records), so no subtree watch walks or reads style per delivery (lint no-raw-mutation-observer).",
  contributions: [],
} satisfies PluginDefinition;
