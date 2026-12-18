import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export {
  afterLayout,
  commitInPhase,
  layoutRead,
  observeInPhase,
  runAsAfterLayout,
  type AfterLayoutRead,
  type AfterLayoutSubject,
  type LayoutRead,
} from "./internal/after-layout";
export { watchPaintedFrames } from "./internal/painted-frames";
export {
  watchMutations,
  type MutationChanges,
} from "./internal/watch-mutations";

export default {
  description:
    "Read layout where the browser already computed it: afterLayout(read) runs `read` once the current frame is styled and laid out, before it paints (a ResizeObserver delivery), batched with every other read of that frame — reads first, then the writes they return, then one React commit (flushSync) — so a layout or style read never forces a synchronous recalc on React's commit path, and a write never sits between two reads. layoutRead(read) is the same read as a handle queued at most once at a time, whose state (queued / writing / idle) the primitive keeps — every exit settles it, a read the loop guard dropped included — so no caller keeps an 'is my read queued' flag that outlives a dropped read. runAsAfterLayout(fn, delivered) lets a ResizeObserver callback join the phase; commitInPhase(update) is its one way to commit before paint — whatever that commit resizes at or above the delivery (which the browser could only deliver a frame late, with a 'ResizeObserver loop' error) is answered in the same phase through the observer's onHeldBack, and its observation restarted at the next frame; observeInPhase(observer, el, onHeldBack?) starts and keeps an observation where the browser can deliver it — at once, or (a target the running delivery can no longer reach) at the next frame — and arms the root trigger with one started outside a phase, so its first callback shares the root's broadcast. A library's own observer (floating-ui's autoUpdate) is kept the same way: the page's ResizeObserver is replaced so its observe() joins the set. element-size and layout-host read through it. watchPaintedFrames(measure, onFrame) hands onFrame every painted frame: measure reads it inside its rendering step, after the step's last ResizeObserver callback (after-layout's writes included), and onFrame gets that value in a task after the paint — never a read of whatever a React commit or timer changed since; its core installer is injected as is by e2e scripts (after-layout/e2e), so the detector and the tests read painted frames one way (auto-scroll's pressed-element watch, its e2e samplers). watchMutations(target, init, onChange) is the one MutationObserver of app code: a delivery only holds its records, and onChange runs once per frame in the after-layout phase with every change since (\"overflow\" past 2,000 held records), so no subtree watch walks or reads style per delivery (lint no-raw-mutation-observer).",
  contributions: [],
} satisfies PluginDefinition;
