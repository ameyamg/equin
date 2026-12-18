import { useEffect } from "react";
import { SubjectError } from "@plugins/packages/plugins/error-subject/core";
import {
  declaredUnowned,
  isScrollOwned,
} from "@plugins/primitives/plugins/dom/plugins/auto-scroll/plugins/owned-mark/core";

/**
 * A vertical scroller that moved while neither the scroll owner owns it nor
 * anything declared it unowned (`unownedScroller`, `<Scroll unowned>`). Its
 * `subject` is the scroller's place (`placeOf`): every one of them is thrown
 * from this one listener, so the stack names no place, and the crash report's
 * fingerprint takes the subject as its scope — one report row per place, as
 * scroll-anchor-moved files one per scroller.
 */
export class UnownedScrollerError extends SubjectError {
  override name = "UnownedScrollerError";
}

/** Boxes the browser scrolls inside itself: their offset is no layout's. */
const FORM_CONTROLS = new Set(["TEXTAREA", "INPUT", "SELECT"]);

/**
 * Whether the box is a scroller by its style. A box that clips (`overflow:
 * hidden`, a closed peek, a fold's tween) is scrolled too — by a caret moving
 * below it, a focus, a reveal — and fires scroll events, but no reader scrolls
 * it: it is not a scroller to own.
 */
function scrollsByStyle(el: Element): boolean {
  const y = getComputedStyle(el).overflowY;
  return y === "auto" || y === "scroll";
}

/**
 * Where the scroller is drawn, stable across page loads: the component that
 * rendered it (ui-context's build-stamped `data-ui-owner`, `Name@file:line`,
 * the same key scroll-anchor-moved's place reads first), else its source
 * stamp, else its tag and first classes.
 */
function placeOf(el: Element): string {
  return (
    el.closest("[data-ui-owner]")?.getAttribute("data-ui-owner") ??
    el.closest("[data-source]")?.getAttribute("data-source") ??
    `${el.tagName.toLowerCase()}${[...el.classList]
      .slice(0, 4)
      .map((c) => `.${c}`)
      .join("")}`
  );
}

function describe(el: Element): string {
  const id = el.id === "" ? "" : `#${el.id}`;
  const classes = [...el.classList]
    .slice(0, 4)
    .map((c) => `.${c}`)
    .join("");
  const owner = el.closest("[data-ui-owner]")?.getAttribute("data-ui-owner");
  return `${el.tagName.toLowerCase()}${id}${classes}${owner ? ` in ${owner}` : ""}`;
}

/**
 * Every vertical `<Scroll>` is owned unless declared (task 11, stage 2d), so
 * an unmarked vertical scroller is one `<Scroll>` does not draw: a raw
 * `overflow: auto` box (a stylesheet, a library's DOM). Nothing can refuse it
 * at build time — a class, a stylesheet, a library's own element — so the
 * first time one moves vertically it is reported, once per place a page,
 * through `reportError` (the page's crash report: one row per place, its
 * fingerprint scoped by the `SubjectError`'s subject). Its offset moved by the reader or
 * by code, nothing keeps what the reader pressed still there.
 *
 * Read at the scroll event, from attributes first: an owned or declared
 * scroller costs two attribute reads. Not seen: scrollers inside a shadow
 * root (their scroll events do not leave it) or a frame (another document),
 * the document's own scroll, form controls, and a box that only clips
 * (`overflow: hidden`: scrolled by a caret or a focus, never by a reader).
 *
 * Compensates for: a scroller drawn without `<Scroll>` has no way to say it
 * is owned or not (task-1797538775-gp8lt5: stage 3 removes the last
 * opt-out, raw scrollers remain); so it is caught at its first move.
 */
export function installUnownedScrollWatch(doc: Document): () => void {
  const seen = new WeakMap<Element, number>();
  const reported = new WeakSet<Element>();
  // One report per place a page: the rows of one raw list, or a scroller
  // remounted, are the same miss.
  const reportedPlaces = new Set<string>();
  // Read once per element: a style read at every scroll event would cost a
  // style recalc each.
  const scroller = new WeakMap<Element, boolean>();
  const onScroll = (event: Event): void => {
    const el = event.target;
    if (!(el instanceof Element) || el === doc.scrollingElement) return;
    if (el === doc.body || FORM_CONTROLS.has(el.tagName)) return;
    if (isScrollOwned(el) || declaredUnowned(el) !== null) return;
    if (reported.has(el)) return;
    let scrolls = scroller.get(el);
    if (scrolls === undefined) {
      scrolls = scrollsByStyle(el);
      scroller.set(el, scrolls);
    }
    if (!scrolls) return;
    const top = el.scrollTop;
    const before = seen.get(el) ?? 0;
    seen.set(el, top);
    // A sideways scroll leaves the vertical offset where it was.
    if (top === before) return;
    reported.add(el);
    const place = placeOf(el);
    if (reportedPlaces.has(place)) return;
    reportedPlaces.add(place);
    reportError(
      new UnownedScrollerError(
        `A vertical scroller moved that the scroll owner does not own and ` +
          `nothing declared unowned: <${describe(el)}>. Draw it with ` +
          `<Scroll> (owned), own it with useScrollOwner, or declare why it ` +
          `cannot be owned (an unownedScroller call, or the <Scroll> ` +
          `unowned prop) and list it in auto-scroll's CLAUDE.md.`,
        { subject: `unowned scroller ${place}` },
      ),
    );
  };
  doc.addEventListener("scroll", onScroll, { capture: true, passive: true });
  return () => doc.removeEventListener("scroll", onScroll, { capture: true });
}

/** Mounted once at `Core.Root`: see `installUnownedScrollWatch`. */
export function UnownedScrollWatch() {
  useEffect(() => installUnownedScrollWatch(document), []);
  return null;
}
