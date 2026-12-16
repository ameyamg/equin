import { useRef, useState, type ReactNode } from "react";
import { useElementSize } from "@plugins/primitives/plugins/dom/plugins/element-size/web";
import { Sticky } from "@plugins/primitives/plugins/css/plugins/sticky/web";
import { useInView } from "@plugins/primitives/plugins/dom/plugins/in-view/web";
import { Theme } from "@plugins/primitives/plugins/css/plugins/theme-boundary/web";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { PaneScroll } from "./pane-scroll";
import "./floating-header.css";
import { defineScriptVar } from "@plugins/primitives/plugins/css/plugins/script-var/web";

/** The floating bar's height, published on the pane's scroll. */
const paneHeaderHeightVar = defineScriptVar({
  name: "--pane-header-height",
  reach: "subtree",
  why: "a page inside the scroll sizes itself to what the bar leaves of the window (the website's live demo frame)",
});

/**
 * The class a floating header's own rule wears (`PaneChrome`'s header row):
 * drawn only once the page runs under the bar, with the mask (below).
 */
export const FLOATING_HEADER_RULE = "floating-header-rule";

/**
 * The pane's one scroll with its header floating over the top of it — the body
 * of a `<PaneChrome floatingHeader>`.
 *
 * The header is the scroll's first child, pinned to its top edge, so the page
 * can run up behind it. It is see-through while the body sits at its top and
 * masks what scrolls under it once anything does; its rule
 * ({@link FLOATING_HEADER_RULE}) comes and goes with the mask.
 *
 * Both are read off the scroll offset itself, by a scroll-driven animation
 * (`floating-header.css`): they fade in over the first pixels scrolled and are
 * painted in the very frame the page moves, in either direction. A state
 * flipped by a scroll observer lands a frame or more after the scroll it
 * answers: a fast flick down showed the page through a still-clear bar for a
 * frame (the Tips page's bulb over the nav), and a flick back up left the bar
 * dark over the page's glow while the overscroll bounce pulled the page down.
 *
 * An engine without scroll timelines keeps the observer: a zero-height marker
 * at the head of the scrolled content, in view exactly while the offset is
 * zero, stamps `data-at-top` on the bar, which the stylesheet's fallback reads.
 *
 * `theme` is the theme scope the header wears, which the page may change as it
 * scrolls (the website's iceberg: the sky's ink over the sky, the sea's once
 * the waterline has passed under the bar). The bar then masks with that
 * theme's own background, not the page's. `glass` frosts the mask instead of
 * painting it opaque.
 *
 * The bar's height is published on the scroll: as its `scroll-padding-top`,
 * so a reveal inside (`revealElement`, `scrollIntoView`) lands below the bar
 * rather than under it, and as `--pane-header-height`, for a page sizing
 * something to what the bar leaves of the window.
 *
 * The body is sealed in its own stacking context (`isolate`), so the header
 * paints over it whatever z-index the page gives its own pieces: a page's
 * layers (the vision zoom's copy over its pinned stage) order among themselves
 * and never against the bar — a tie with the bar's layer would otherwise put a
 * later-in-DOM page layer on top of it, its text showing through the mask.
 */
export function FloatingHeaderScroll({
  header,
  theme,
  glass = false,
  solid = false,
  own = false,
  children,
}: {
  header: ReactNode;
  /** The theme scope the header wears (`PaneChrome headerTheme`). */
  theme?: string;
  /** Frost the mask instead of painting it opaque (`PaneChrome headerGlass`). */
  glass?: boolean;
  /**
   * Masked now, wherever the page is, with no rule under it: the header's menu
   * is open below it, and the two read as one sheet.
   */
  solid?: boolean;
  /** The scroller is owned by the scroll owner (`PaneChrome ownScroll`). */
  own?: boolean;
  children: ReactNode;
}) {
  const scrollRef = useRef<HTMLElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  // For the stylesheet's fallback only. Every scroll opens at its top, and the
  // first delivery confirms or corrects it within a frame.
  const [atTop, setAtTop] = useState(true);
  useInView(topRef, (entry) => setAtTop(entry.isIntersecting), {
    root: scrollRef,
  });
  const [barRef, barHeight] = useElementSize((s) => s.height);
  const bar = (
    <Sticky
      ref={barRef}
      mask={glass ? "glass" : true}
      data-at-top={atTop ? "" : undefined}
      data-solid={solid ? "" : undefined}
      className={cn(
        "floating-header",
        // the bar masks with the background of the theme it wears, which the
        // boundary around it re-themes but (painting nothing) does not publish
        theme !== undefined && "[--chrome-mask:var(--background)]",
      )}
    >
      {header}
    </Sticky>
  );
  return (
    <PaneScroll
      ref={scrollRef}
      own={own}
      style={{
        scrollPaddingTop: barHeight,
        ...paneHeaderHeightVar.style(`${barHeight}px`),
      }}
    >
      <div ref={topRef} aria-hidden />
      {theme === undefined ? (
        bar
      ) : (
        <Theme name={theme} surface="none" className="contents">
          {bar}
        </Theme>
      )}
      <div className="isolate h-full">{children}</div>
    </PaneScroll>
  );
}
