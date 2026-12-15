// Verifies the grid views on the DataView's focus group (part 5 of the
// arrow-keys plan, research/2026-12-15-primitives-focus-group-arrow-keys.md):
// a windowed gallery and a windowed masonry each have ONE Tab stop among
// their items; → / ↓ / ↑ / ← move focus by the grid's geometry (the stop to
// the right, the one below in the same column, back up, and to the left); End reaches the
// last item (mounting it in the window, scrolled to the end) and Home the
// first; and a focused item survives scrolling away — ↓ after the scroll
// brings the next one below it into view.
//
//   ./equin run plugins/primitives/plugins/data-view/e2e/grid-arrow-keys.ts
//
// Both surfaces are exhibits (fixture rows, nothing written): the gallery's
// 240 cards (`gallery/many`) and the masonry's 3,000 pictures
// (`masonry/thousands`), each over its view's windowing threshold.
import type { Page } from "playwright";
import {
  boot,
  pathUrl,
  report,
  withBrowser,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";

export const e2e = {
  kind: "test",
  target: "build",
  writes: false,
  // Exhibits: fixture rows, the same on every build.
  run: "auto",
} satisfies E2eScript;

const SURFACES = [
  {
    name: "gallery",
    path: "/debug/exhibit-stage/gallery/many;width=1280",
    // The cards in data order: the walk's last is the last row.
    last: "card-239" as string | null,
  },
  {
    name: "masonry",
    path: "/debug/exhibit-stage/masonry/thousands;width=1280;view.primitives.data-view.masonry.exhibit.thousands=grid",
    // Newest first; the walk's last is the oldest, laid out at the bottom.
    last: null as string | null,
  },
];

/** An item's stop: the element carrying the focus key, inside a row. */
const STOP = "[data-row-key] [data-focus-key], [data-row-key][data-focus-key]";

interface Box {
  key: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Probe {
  tabStops: number;
  stops: number;
  focused: Box | null;
  focusedInView: boolean;
  scrollTop: number;
  scrollMax: number;
}

async function probe(page: Page): Promise<Probe> {
  return page.evaluate((STOP) => {
    const all = [...document.querySelectorAll<HTMLElement>(STOP)];
    let scroller: HTMLElement | null = all[0]?.parentElement ?? null;
    while (scroller) {
      const oy = getComputedStyle(scroller).overflowY;
      if (
        (oy === "auto" || oy === "scroll") &&
        scroller.scrollHeight > scroller.clientHeight
      )
        break;
      scroller = scroller.parentElement;
    }
    const root = scroller ?? document.documentElement;
    const active = document.activeElement as HTMLElement | null;
    const key = active?.getAttribute("data-focus-key") ?? null;
    let focused = null;
    let focusedInView = false;
    if (active && key !== null) {
      const r = active.getBoundingClientRect();
      const v = root.getBoundingClientRect();
      focused = { key, x: r.left, y: r.top, w: r.width, h: r.height };
      focusedInView = r.bottom > v.top && r.top < v.bottom;
    }
    return {
      tabStops: all.filter((s) => s.tabIndex === 0).length,
      stops: all.length,
      focused,
      focusedInView,
      scrollTop: root.scrollTop,
      scrollMax: root.scrollHeight - root.clientHeight,
    };
  }, STOP);
}

async function press(page: Page, key: string): Promise<Probe> {
  await page.keyboard.press(key);
  await page.waitForTimeout(300);
  return probe(page);
}

async function scrollTo(page: Page, fraction: number): Promise<void> {
  await page.evaluate(
    ({ STOP, fraction }) => {
      let el = document.querySelector<HTMLElement>(STOP)?.parentElement;
      while (el) {
        const oy = getComputedStyle(el).overflowY;
        if (
          (oy === "auto" || oy === "scroll") &&
          el.scrollHeight > el.clientHeight
        )
          break;
        el = el.parentElement;
      }
      if (el) el.scrollTop = (el.scrollHeight - el.clientHeight) * fraction;
    },
    { STOP, fraction },
  );
  await page.waitForTimeout(700);
}

const overlapX = (a: Box, b: Box): boolean =>
  a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1;
const overlapY = (a: Box, b: Box): boolean =>
  a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;

await withBrowser(async (h) => {
  const r = report("DataView grids answer the arrow keys by geometry");
  for (const surface of SURFACES) {
    const { page, captured } = await h.session({
      viewport: { width: 1280, height: 900 },
    });
    await boot(page, pathUrl(surface.path), { marker: STOP, settleMs: 1500 });
    const at = await probe(page);
    r.ok(
      `${surface.name}: one Tab stop among its items`,
      at.tabStops === 1 && at.stops > 1,
      `${at.tabStops} of ${at.stops} stops`,
    );
    await page.evaluate((STOP) => {
      const stops = [...document.querySelectorAll<HTMLElement>(STOP)];
      stops.find((s) => s.tabIndex === 0)!.focus();
    }, STOP);
    const start = (await probe(page)).focused!;

    // → : the stop beside it, on its line.
    let p = await press(page, "ArrowRight");
    const right = p.focused;
    r.ok(
      `${surface.name}: → moves to the item to the right`,
      right !== null &&
        right.key !== start.key &&
        right.x > start.x &&
        overlapY(right, start),
      `${start.key} → ${right?.key}`,
    );
    // ↓ : the stop below, in the same column.
    p = await press(page, "ArrowDown");
    const below = p.focused;
    r.ok(
      `${surface.name}: ↓ moves to the item below, same column`,
      below !== null &&
        right !== null &&
        below.y >= right.y + right.h - 1 &&
        overlapX(below, right) &&
        p.focusedInView,
      `${right?.key} ↓ ${below?.key}`,
    );
    // ↑ : back to the stop above it, in the same column — the one ↓ left.
    p = await press(page, "ArrowUp");
    const up = p.focused;
    r.ok(
      `${surface.name}: ↑ moves back to the item above, same column`,
      up !== null && right !== null && up.key === right.key,
      `${below?.key} ↑ ${up?.key}, wanted ${right?.key}`,
    );
    // ← : the stop beside it, to the left (on the top line: where we began).
    p = await press(page, "ArrowLeft");
    const left = p.focused;
    r.ok(
      `${surface.name}: ← moves to the item to the left`,
      left !== null && up !== null && left.x < up.x && overlapY(left, up),
      `${up?.key} ← ${left?.key}`,
    );

    // End: the walk's last item, mounted by the window and scrolled in.
    p = await press(page, "End");
    await page.waitForTimeout(600);
    p = await probe(page);
    r.ok(
      `${surface.name}: End focuses the last item, scrolled into view`,
      p.focused !== null &&
        p.focusedInView &&
        (surface.last === null || p.focused.key === surface.last) &&
        p.scrollMax > 0 &&
        p.scrollTop > p.scrollMax * 0.8,
      `${p.focused?.key}; scroll ${Math.round(p.scrollTop)}/${Math.round(p.scrollMax)}`,
    );
    p = await press(page, "Home");
    await page.waitForTimeout(600);
    p = await probe(page);
    r.ok(
      `${surface.name}: Home focuses the first item`,
      p.focused !== null &&
        p.focusedInView &&
        p.scrollTop < 400 &&
        p.focused.key !== null,
      `${p.focused?.key}; scroll ${Math.round(p.scrollTop)}`,
    );

    // Focus survives scrolling away: the item stays mounted and focused,
    // and ↓ moves on from it, bringing the next one into view.
    p = await press(page, "ArrowDown");
    const held = p.focused!;
    await scrollTo(page, 0.6);
    const away = await probe(page);
    r.ok(
      `${surface.name}: the focused item stays focused while scrolled away`,
      away.focused?.key === held.key && !away.focusedInView,
      `${away.focused?.key} in view: ${away.focusedInView}`,
    );
    p = await press(page, "ArrowDown");
    r.ok(
      `${surface.name}: ↓ after the scroll moves on and reveals the item`,
      p.focused !== null && p.focused.key !== held.key && p.focusedInView,
      `${held.key} ↓ ${p.focused?.key}`,
    );

    const errors = [
      ...captured.pageErrors,
      ...captured.consoleErrors.filter(
        (e) => !/Failed to load resource/.test(e),
      ),
    ];
    r.ok(
      `${surface.name}: no page errors`,
      errors.length === 0,
      errors.join("\n"),
    );
  }
});
