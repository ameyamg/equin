// Checks that the keyboard scrolls a pane's body after a click on its plain
// content, and that Ctrl+A selects the body: on each screen given, it clicks a
// point inside the pane body that is not a control, presses PageDown, Space
// (reported only: a screen may bind it), ArrowDown and Home, and reads the offset of the scroller under that point
// after each; then presses Ctrl+A and reads where the selection is. Read-only.
//
// Focus on a box AROUND a scroller scrolls nothing (every pane on `layout` lost
// its keyboard scrolling that way, 2026-12-07). Since select scopes hold no
// focus (2026-12-17), a click on plain content leaves the focus on the page,
// and the browser scrolls the scroller under the click.
//
// Usage:
//   ./equin run plugins/primitives/plugins/css/plugins/surface-parts/e2e/keyboard-scroll.ts \
//     --paths "/agents/responsiveness-trend,/chord"
//   … --url http://equin.localhost:<port>   (another deploy)
//   … --height 420   (a short window, so a short panel overflows)
// A screen whose body does not overflow is reported as "no scroll room" and
// fails: give screens long enough to scroll.

import {
  arg,
  numArg,
  pathUrl,
  withBrowser,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import { waitForScreenReady } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/plugins/page-ready/core";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";

export const e2e = {
  kind: "tool",
  target: "build",
  writes: false,
  run: {
    manual: ["arguments"],
    why: "Needs screens whose body is long enough to scroll on the deploy it opens.",
  },
} satisfies E2eScript;

const paths = arg("paths", "")
  .split(",")
  .map((p) => p.trim())
  .filter((p) => p !== "");
if (paths.length === 0) throw new Error("keyboard-scroll: --paths is required");

interface Probe {
  /** A point on plain content of the longest scroller, or null. */
  point: [number, number] | null;
  layout: string | null;
}

const failed: string[] = [];

await withBrowser(async (h) => {
  const { page } = await h.session({
    viewport: { width: 1400, height: numArg("height", 900) },
    colorScheme: "light",
  });
  for (const path of paths) {
    await page.goto(pathUrl(path));
    await waitForScreenReady(page);
    await page.waitForTimeout(1500);
    const probe: Probe = await page.evaluate(() => {
      const scrolls = (el: Element) => {
        const overflowY = getComputedStyle(el).overflowY;
        return (
          el.scrollHeight > el.clientHeight + 200 &&
          (overflowY === "auto" || overflowY === "scroll")
        );
      };
      // The screen's main body: the scroller with the largest visible box
      // (a sidebar's list may be longer, and is not what is checked).
      let target: Element | null = null;
      let area = 0;
      for (const el of document.querySelectorAll("*")) {
        if (!scrolls(el)) continue;
        const box = el.getBoundingClientRect();
        if (box.width * box.height > area) {
          target = el;
          area = box.width * box.height;
        }
      }
      if (target === null) return { point: null, layout: null };
      target.setAttribute("data-kbd-probe", "");
      const box = target.getBoundingClientRect();
      const layout =
        target.closest(".part-pane")?.getAttribute("data-layout") ?? null;
      // A point in the scroller on something that is no control and no
      // editable text: plain content, where a click moves the focus to the
      // nearest focusable ancestor.
      for (let y = box.top + 30; y < box.bottom - 10; y += 14) {
        for (let x = box.left + 30; x < box.right - 30; x += 40) {
          const hit = document.elementFromPoint(x, y);
          if (hit === null || !target.contains(hit)) continue;
          if (
            hit.closest(
              "button,a,input,textarea,select,summary,[role=button],[role=link],[contenteditable=true]",
            ) !== null
          )
            continue;
          // A focusable box INSIDE the body (a tree row, a card) takes the
          // click and may handle the keys itself: not plain content.
          const focusable = hit.closest("[tabindex]");
          if (
            focusable !== null &&
            focusable !== target &&
            target.contains(focusable)
          )
            continue;
          return { point: [x, y] as [number, number], layout };
        }
      }
      return { point: null, layout };
    });
    if (probe.point === null) {
      failed.push(path);
      console.log(
        `FAILED ${path}: no scroll room or no plain content to click`,
      );
      continue;
    }
    const offset = () =>
      page.evaluate(
        () => document.querySelector("[data-kbd-probe]")?.scrollTop ?? -1,
      );
    /** Whether the body is scrolled to its end (a key then moves nothing). */
    const atEnd = () =>
      page.evaluate(() => {
        const el = document.querySelector("[data-kbd-probe]");
        return (
          el === null || el.scrollTop >= el.scrollHeight - el.clientHeight - 1
        );
      });
    await page.mouse.click(probe.point[0], probe.point[1]);
    const steps: string[] = [];
    let ok = true;
    let before = await offset();
    for (const key of ["PageDown", "Space", "ArrowDown"]) {
      await page.keyboard.press(key);
      await page.waitForTimeout(700);
      const after = await offset();
      const ended = await atEnd();
      steps.push(
        `${key} ${before}→${after}${ended && after === before ? " (at its end)" : ""}`,
      );
      // The first key must move the body; a later one may find it at its end.
      // Space may be the screen's own key (a player's play / pause), so it
      // is reported and not required.
      if (after <= before && key !== "Space" && !(ended && key !== "PageDown"))
        ok = false;
      before = after;
    }
    await page.keyboard.press("Home");
    await page.waitForTimeout(700);
    const home = await offset();
    steps.push(`Home →${home}`);
    if (home !== 0) ok = false;
    await page.keyboard.press("ControlOrMeta+a");
    const selection = await page.evaluate(() => {
      const sel = getSelection();
      const scroller = document.querySelector("[data-kbd-probe]");
      if (sel === null || sel.rangeCount === 0 || scroller === null)
        return {
          where: "none" as const,
          focus: "none" as const,
          chars: 0,
          hasText: false,
        };
      const node = sel.getRangeAt(0).commonAncestorContainer;
      const active = document.activeElement;
      const onPage = active === null || active === document.body;
      // The Ctrl+A scope of a pane on the part is the part's scroller. A
      // scroller the content brings (a Column's body in a `fill` pane)
      // stands inside it, with what the content pins around it (a footer):
      // selecting the part's body is then right, and said as such.
      const part = scroller.closest(".part-scroll");
      return {
        where:
          scroller === node
            ? ("body" as const)
            : scroller.contains(node)
              ? ("inside" as const)
              : part !== null && part !== scroller && part.contains(node)
                ? ("pane-body" as const)
                : ("outside" as const),
        focus: onPage
          ? ("page" as const)
          : active === scroller
            ? ("on" as const)
            : scroller.contains(active)
              ? ("inside" as const)
              : ("around" as const),
        chars: sel.toString().length,
        // A body with no text to select (a canvas, an icon grid) selects
        // nothing, rightly.
        hasText: (scroller as HTMLElement).innerText.trim() !== "",
      };
    });
    // Nothing selected, a selection past the pane's body, or the focus left
    // on a box around the scroller (which the keyboard cannot scroll): failed.
    if (
      selection.where === "none" ||
      (selection.chars === 0 && selection.hasText) ||
      selection.where === "outside" ||
      selection.focus === "around"
    )
      ok = false;
    const WHERE = {
      none: "nothing selected",
      body: "the body",
      inside: "inside the body",
      "pane-body": "the pane's body (around the probed scroller)",
      outside: "OUTSIDE the body",
    };
    const FOCUS = {
      none: "no focus read",
      on: "on the scroller",
      inside: "inside the scroller",
      page: "on the page (the browser scrolls the box last clicked)",
      around: "AROUND the scroller",
    };
    const selectionText = `${WHERE[selection.where]}, ${selection.chars} chars; focus ${FOCUS[selection.focus]}`;
    if (!ok) failed.push(path);
    console.log(
      `${ok ? "ok    " : "FAILED"} ${path} [layout ${probe.layout ?? "none"}]: ${steps.join(", ")}; Ctrl+A: ${selectionText}`,
    );
  }
});

if (failed.length > 0) {
  console.log(`failed: ${failed.join(", ")}`);
  process.exitCode = 1;
}
