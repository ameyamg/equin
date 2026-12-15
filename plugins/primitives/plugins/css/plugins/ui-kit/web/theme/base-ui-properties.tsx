import { useLayoutEffect } from "react";

/**
 * base-ui's ScrollArea registers four custom properties (`CSS.registerProperty`,
 * `inherits: false`) the first time a ScrollArea viewport mounts in the page.
 * A property registration restyles EVERY element of the document, so the
 * cost is the size of the page at that moment: the first ScrollArea a long
 * page opens (the page's version-history dialog over a 1,322-block page —
 * 35k elements) forced a 0.4–1.75 s style recalc inside its click
 * (report-1797292966-9e6n69, report-1797296645-z7fgpt).
 *
 * So the page registers them itself, once, at boot — while the document is
 * still the shell — with exactly base-ui's declarations. base-ui's own
 * attempt then throws "already registered", which it catches: a refused
 * registration changes nothing and restyles nothing.
 *
 * Mirrors base-ui 1.9's `removeCSSVariableInheritance`
 * (`scroll-area/viewport/ScrollAreaViewport`): skipped on WebKit, where base-ui
 * skips it too (Safari cannot opt a descendant back in with `inherit`), by
 * base-ui's own engine test. A base-ui upgrade that renames the variables
 * only brings the boot-time cost back (its registration then succeeds at the
 * first mount, as before); it breaks nothing.
 */
const SCROLL_AREA_OVERFLOW_VARS = [
  "--scroll-area-overflow-x-start",
  "--scroll-area-overflow-x-end",
  "--scroll-area-overflow-y-start",
  "--scroll-area-overflow-y-end",
] as const;

export function registerBaseUiProperties(): void {
  if (typeof CSS === "undefined" || !("registerProperty" in CSS)) return;
  // base-ui's `platform.engine.webkit`.
  if (CSS.supports("-webkit-backdrop-filter:none")) return;
  for (const name of SCROLL_AREA_OVERFLOW_VARS) {
    try {
      CSS.registerProperty({
        name,
        syntax: "<length>",
        inherits: false,
        initialValue: "0px",
      });
    } catch (err) {
      // Registered already: this page registered it (a remount), or a
      // ScrollArea mounted first. Anything else is not ours to absorb.
      if (
        err instanceof DOMException &&
        err.name === "InvalidModificationError"
      )
        continue;
      throw err;
    }
  }
}

/** Mounted at Core.Root: registers {@link registerBaseUiProperties} at boot. */
export function BaseUiProperties() {
  useLayoutEffect(() => registerBaseUiProperties(), []);
  return null;
}
