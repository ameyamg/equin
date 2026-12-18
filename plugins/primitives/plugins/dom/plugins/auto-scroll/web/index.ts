import {
  Core,
  type PluginDefinition,
} from "@plugins/framework/plugins/web-sdk/core";
import { BrowserHoldRelease } from "./browser-hold-release";
import { PressedWatch } from "./pressed-watch";
import { UnownedScrollWatch } from "./unowned-scroll-watch";

export { useStickyScroll } from "./use-sticky-scroll";
export type {
  StickyScrollHandle,
  StickyScrollPersist,
  UseStickyScrollOptions,
} from "./use-sticky-scroll";
export { scrollToBottom, scrollToTop } from "./scroll-to-bottom";
export type { ScrollToBottomOptions } from "./scroll-to-bottom";
export { scrollChildIntoView } from "./scroll-child-into-view";
export { scrollChainBy } from "./scroll-chain-by";
export type {
  ScrollAlign,
  ScrollChildIntoViewOptions,
} from "./scroll-child-into-view";
export { useEdgeAutoScroll } from "./use-edge-auto-scroll";
export type {
  EdgeAutoScroll,
  EdgeScrollSurface,
  UseEdgeAutoScrollOptions,
} from "./use-edge-auto-scroll";
export { KeepAnchorAcross } from "./keep-anchor-across";
export type { KeepAnchorAcrossProps } from "./keep-anchor-across";
export { keepInPlace, keepInPlaceAfter } from "./keep-in-place";
export { holdScrollRoom } from "./hold-scroll-room";
export {
  assertNotOwned,
  declareLayoutMotion,
  OwnedScrollRoom,
  PIN_HEAD_ATTR,
  ScrollOwnedError,
  scrollOwnerOf,
  useScrollOwner,
  watchScrollOwner,
} from "./scroll-owner";
export type {
  FollowHandle,
  FollowOptions,
  LayoutMotion,
  LocatedRegion,
  ScrollOwner,
  WindowedRegion,
} from "./scroll-owner";
export type { HoldScrollRoomOptions, ScrollRoomHold } from "./hold-scroll-room";
export { cloneWithScroll } from "./clone-with-scroll";
export type { CloneWithScrollOptions } from "./clone-with-scroll";
export { restoreScrollOffset } from "./restore-scroll-offset";
export { unownedScroller, useUnownedScroller } from "./unowned-scroller";
export { glideScroll } from "./glide-scroll";
export type { CubicBezier, GlideScrollOptions } from "./glide-scroll";
export { useScrollAcrossReload } from "./use-scroll-across-reload";
export type { KeptInstances } from "./use-scroll-across-reload";
export { KeepScrollScope, useKeptScroll } from "./keep-scroll-scope";
export { SCROLLER_ATTR, scrollerKeep } from "./scroller-marks";
export type { ScrollerKeep } from "./scroller-marks";
export { ScrollRevival } from "./scroll-revival";
export { announceNavigation } from "./announce-navigation";
export { pressedMovedSink } from "./pressed-watch";
export type { PressedMovedFault } from "./internal/pressed-watch";
export type { PressFrame, PressMove } from "./internal/press-trace";
export {
  findScrollParent,
  ScrollParentUnknownError,
} from "./internal/find-scroll-parent";
export type { FindScrollParentOptions } from "./internal/find-scroll-parent";

export default {
  description:
    "The scroll-owning primitive: the one sanctioned home for driving a scroll container. The scroll owner (every vertical <Scroll> renders OwnedScrollRoom unless declared unowned (its unowned prop, a reason from a closed set); a scroller not drawn by <Scroll> calls useScrollOwner or is declared with unownedScroller): one writer per scroller — its position is state (start / end / anchor / offset) that only reader input and declared navigations change, reconciled once per frame after layout against the anchor's wanted top (what the reader pressed does not move), its end room a first-child marker raised before the write and lowered only by reader scroll, the browser's scroll anchoring off only while it holds a claim; scrollOwnerOf(el) → reveal / actOn / locate / follow / restore, declareLayoutMotion(box) for a tween no event announces, and every compensator throws ScrollOwnedError on an owned scroller, holdScrollRoom included (the fold clock declares its motion instead). Stick-to-bottom streaming (useStickyScroll: the scroll owner's end mode on an owned <Scroll>, content growing in an animation followed frame by frame as the owner follows any layout motion; its JumpToBottomButton is the jump-button child, drawn with ui-kit, which this plugin never imports so ui-kit's own scrollers can be owned), container-scoped scrollToBottom / scrollChildIntoView, a scroll glided frame by frame on a given CSS curve so it moves in step with a transition beside it (glideScroll), gesture-agnostic edge auto-scroll (useEdgeAutoScroll), scroll kept across a wholesale DOM swap (restoreScrollOffset from a caller's own snapshot; its top on an unowned scroller only — a horizontal { left } (miller's row) is a navigation-class writer and stays), the reader's anchor kept on screen across a commit that resizes content above it (KeepAnchorAcross), an element kept at its screen position across a re-layout (keepInPlace), content shrinking under a reader at the end never pulling what they see down (holdScrollRoom, on a scroller not owned yet — a rollout stopgap: a marker holding the scroller's end where the viewport's bottom was while a shrink lands, given back as the reader scrolls up), a deep copy that keeps its scroll offsets (cloneWithScroll, for a stand-in drawn while content leaves, or — visibleOnly — a picture of only what shows), an inner scroller's offset kept across a page reload (useScrollAcrossReload, or useKeptScroll(name) — keyed by the enclosing KeepScrollScope, the pane instance — put back as async content arrives until reached or the reader takes over; on an owned scroller handed to the owner's offset mode) and across an unloaded subtree's revival (ScrollRevival: an in-app tab mounted again), each scroller's keep as DOM marks the dev loss detector reads (scrollerKeep: kept by whatever keeps its offset, transient, a follower, or unkept — and two live scrollers keeping under one key throw), the shared findScrollParent discovery (throwing while the page's stylesheet has not applied — the answer would be the document; wait on dom/page-styles), and — mounted once at Core.Root — the browser's hold on a fragment target released at the reader's first input (WebKit re-reveals a #id / text-fragment target after every layout until the DOCUMENT is scrolled, which an inner scroller never is: an animated page pulled the reader back on every frame), and the pressed-element watch (PressedWatch: every press in a [data-scroller] watched until its motion settles, the element moving in its scroller with no reader scroll input emitted with a per-frame trace into pressedMovedSink), and the unowned-scroller watch (UnownedScrollWatch: a vertical scroller that moves while neither owned nor declared unowned is reported once, an UnownedScrollerError through reportError).",
  contributions: [
    Core.Root({ component: BrowserHoldRelease, scope: "page" }),
    Core.Root({ component: PressedWatch, scope: "page" }),
    Core.Root({ component: UnownedScrollWatch, scope: "page" }),
  ],
} satisfies PluginDefinition;
