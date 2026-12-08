import { memo, useLayoutEffect, useRef } from "react";
import { observeSectionReach } from "@plugins/apps/plugins/deploy/plugins/analytics/plugins/collect/web";
import { findScrollParent } from "@plugins/primitives/plugins/dom/plugins/auto-scroll/web";
import { usePageStylesApplied } from "@plugins/primitives/plugins/dom/plugins/page-styles/web";
import { useResizeObserver } from "@plugins/primitives/plugins/dom/plugins/element-size/web";
import { WebsiteHero } from "@plugins/apps/plugins/website/plugins/shell/web";
import { AnimationHost } from "@plugins/reports/plugins/render-loop/web";
import { CHAPTERS, isSpan } from "../internal/chapters";
import {
  mountPluginSystemScroll,
  type PluginSystemScroll,
} from "../internal/scroll";
import { defineScriptVar } from "@plugins/primitives/plugins/css/plugins/script-var/web";
import "./plugin-system-zoom.css";

/** A held chapter's stretch length: read by its own .psys-step.is-hold for its scroll height. */
const spanVar = defineScriptVar({ name: "--ps-span", reach: "self" });

/**
 * The plugin system page: the heading, then how equin is put together as one
 * isometric zoom out — a pinned WebGL stage behind eight chapter cards, from a
 * single plugin to the whole system — with a chapter strip pinned under the
 * site header while it is read.
 *
 * React renders the markup once (memoised, no props) and never re-renders it:
 * the scroll skeleton (`internal/scroll.ts`) and the scene (`internal/scene.ts`)
 * own the DOM from mount on, exactly as the prototype's script owned its page.
 *
 * Analytics: each chapter card records `section_reach` as
 * `plugin-system/<key>` when it reaches the upper half of the screen (the
 * heading records `plugin-system/hero` itself).
 */
export function PluginSystemZoom() {
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<PluginSystemScroll | null>(null);
  // the pane's scroll container is decided by the page's styles: mount once they apply (a tab loaded in the
  // background mounts first, when no ancestor scrolls yet)
  const styled = usePageStylesApplied();

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || !styled) return;
    const scroll = mountPluginSystemScroll(root);
    scrollRef.current = scroll;
    const cards = [...root.querySelectorAll<HTMLElement>(".psys-card")];
    const reach = cards.map((el, i) =>
      observeSectionReach(el, `plugin-system/${CHAPTERS[i]!.key}`),
    );
    return () => {
      scrollRef.current = null;
      for (const stop of reach) stop();
      scroll.dispose();
    };
  }, [styled]);

  // the pane's viewport is the page's "screen", and the page's height moves the cards: refit on either
  useResizeObserver(
    () =>
      rootRef.current && styled
        ? [findScrollParent(rootRef.current), rootRef.current]
        : null,
    () => scrollRef.current?.resize(),
    { deps: [styled] },
  );

  return (
    <div ref={rootRef} className="plugin-system">
      <div className="psys-hero">
        <WebsiteHero
          kind="page"
          lead="Everything is "
          accent="a plugin"
          lede="From a single button to a whole suite of apps: the plugin system, explained."
        />
      </div>
      <ZoomMarkup />
    </div>
  );
}

/** The zoom's static markup. Memoised with no props, so React never touches it after mount. */
const ZoomMarkup = memo(function ZoomMarkup() {
  return (
    <section className="psys">
      <div className="psys-strip-pin">
        <div className="psys-strip">
          <div className="psys-strip-seg">
            {CHAPTERS.map((c) => (
              <button
                key={c.key}
                type="button"
                title={c.name}
                aria-label={c.name}
              />
            ))}
          </div>
          <div className="psys-strip-label" />
        </div>
      </div>
      {/* The scene draws the stage on its own rAF loop: an animation host, so
          the render-loop detector reads its frames as frames, not a loop. */}
      <AnimationHost className="psys-stage" aria-hidden="true" />
      <div className="psys-track">
        {CHAPTERS.map((c) => (
          <section
            key={c.key}
            className={[
              "psys-step",
              c.tall ? "is-long" : "",
              isSpan(c.p) ? "is-hold" : "",
            ]
              .filter(Boolean)
              .join(" ")}
            id={`chapter-${c.key}`}
            style={isSpan(c.p) ? spanVar.style(c.p[1] - c.p[0]) : undefined}
          >
            <article className="psys-card">
              <h2 className="psys-card-title">{c.title}</h2>
              <p className="psys-card-body">{c.body}</p>
            </article>
          </section>
        ))}
      </div>
    </section>
  );
});
