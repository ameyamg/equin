import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export {
  useElementSize,
  useResizeObserver,
  useResizeObserverSet,
  type ElementSize,
  type ResizeTarget,
} from "./internal/element-size";
export { useScrollerPlacement } from "./internal/scroller-placement";
export { SIZE_PENDING_ATTR, pendingSizesIn } from "./internal/size-pending";
export {
  clientWidthPx,
  inlineInsetPx,
  layoutHeightPx,
  layoutWidthPx,
  lengthPx,
} from "./internal/layout-width";

export default {
  description:
    "Element-size ResizeObserver idiom as a primitive: useElementSize(select) reactively measures an element's layout size, projected by select onto what the caller reads and committed only when that projection changes (callback ref; the observer's own border-box size, so a transform never freezes a wrong value; its first delivery shares the after-layout root's broadcast, so the commit it makes may change layout at any depth), useResizeObserver(target, onResize, {debounce, deps}) is the substrate (its observed set re-resolved through target whenever an observed element is detached or its parent's child list changes, so a getter naming DOM the caller does not own never keeps watching a replaced box), useResizeObserverSet(onResize) observes a changing set of elements (windowed rows) through one observer, and useScrollerPlacement(region, scroller, onMove, content) runs onMove whenever a box deciding where region sits in scroller resizes or is replaced — every region of one scroller sharing one observer over the union of their boxes — initial measure after layout and before paint (dom/after-layout: no forced recalc on the commit path), resize callbacks debounced into the next frame's after-layout phase (never its animation callbacks, which run before its style/layout), every observation started through after-layout's observeInPhase and every commit made through its commitInPhase (an observation is never held back into a 'ResizeObserver loop', and what a commit inside a delivery resizes above it is answered in the same phase), auto cleanup. The single sanctioned home for the hand-rolled ResizeObserver-for-size idiom. layoutWidthPx(el) / layoutHeightPx(el) / clientWidthPx(el) / inlineInsetPx(el) read a box's layout width, height, padding-box width (less a scrollbar) and horizontal padding+border, fractional and untransformed — the widths a measure reads; SIZE_PENDING_ATTR / pendingSizesIn(el): a box that sizes itself late (a fitted InlineFrame before its document reports) marks itself pending, so what moves layout towards it holds instead of reading 0; its lint rule no-rounded-width-in-measure refuses offsetWidth / clientWidth in a useResizeObserver / useResizeObserverSet callback or an afterLayout read (each rounds its box on its own, so a fit decision summing them can flip every pass).",
  contributions: [],
} satisfies PluginDefinition;
