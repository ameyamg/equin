// Verifies the DataView's focus group on real surfaces (part 4 of the
// arrow-keys plan, research/2026-12-15-primitives-focus-group-arrow-keys.md):
// a windowed list and a flat table each have ONE Tab stop among their rows;
// ↓ / ↑ move focus to the next / previous row as drawn; End reaches the last
// loaded row (mounting it in a window) and Home the first; and a focused row
// survives scrolling away — ↓ after the scroll moves to the row after it and
// brings it back into view.
//
//   ./equin run plugins/primitives/plugins/data-view/e2e/arrow-keys.ts \
//     [--list-path /agents/all-conversations] [--table-path <route>]
//
// The defaults are surfaces of the agent manager; pass your own where they
// differ (the table path names a view of the Tasks list).
import type { Page } from "playwright";
import {
  arg,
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
  run: {
    manual: ["stateful"],
    why: "Needs a list over the windowing threshold (100 rows) and a flat table view, named by route; their data is the deploy's.",
  },
} satisfies E2eScript;

const SURFACES = [
  { name: "list", path: arg("list-path", "/agents/all-conversations") },
  {
    name: "flat table",
    path: arg(
      "table-path",
      "/agents/tasks;view.tasks-list=view-da11bc5c-e504-41ad-a788-f886252dfcda",
    ),
  },
];

/** The scroller of the DataView's rows and what is focused, read in page. */
interface Probe {
  tabStops: number;
  stops: number;
  rows: number;
  focused: string | null;
  focusedInView: boolean;
  /** Keys of the mounted stops, in document order. */
  keys: string[];
  scrollTop: number;
  scrollMax: number;
}

async function probe(page: Page): Promise<Probe> {
  return page.evaluate(() => {
    const first = document.querySelector<HTMLElement>(
      "[data-row-key][data-focus-key]",
    )!;
    let scroller: HTMLElement | null = first.parentElement;
    while (scroller) {
      const oy = getComputedStyle(scroller).overflowY;
      if (
        (oy === "auto" || oy === "scroll") &&
        scroller.scrollHeight > scroller.clientHeight
      )
        break;
      scroller = scroller.parentElement;
    }
    const root = scroller ?? document.body;
    const stops = [
      ...root.querySelectorAll<HTMLElement>("[data-row-key][data-focus-key]"),
    ];
    const active = document.activeElement as HTMLElement | null;
    const focused = active?.getAttribute("data-focus-key") ?? null;
    let focusedInView = false;
    if (active && focused !== null) {
      const r = active.getBoundingClientRect();
      const v = root.getBoundingClientRect();
      focusedInView = r.bottom > v.top && r.top < v.bottom;
    }
    return {
      tabStops: stops.filter((s) => s.tabIndex === 0).length,
      stops: stops.length,
      rows: root.querySelectorAll("[data-row-key]").length,
      focused,
      focusedInView,
      keys: stops.map((s) => s.getAttribute("data-focus-key")!),
      scrollTop: root.scrollTop,
      scrollMax: root.scrollHeight - root.clientHeight,
    };
  });
}

async function scrollRows(page: Page, fraction: number): Promise<void> {
  await page.evaluate((fraction) => {
    const first = document.querySelector<HTMLElement>(
      "[data-row-key][data-focus-key]",
    )!;
    let el: HTMLElement | null = first.parentElement;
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
  }, fraction);
  await page.waitForTimeout(600);
}

async function press(page: Page, key: string): Promise<Probe> {
  await page.keyboard.press(key);
  await page.waitForTimeout(250);
  return probe(page);
}

await withBrowser(async (h) => {
  const r = report("DataView rows answer the arrow keys");
  for (const surface of SURFACES) {
    const { page, captured } = await h.session({
      viewport: { width: 1280, height: 900 },
    });
    await boot(page, pathUrl(surface.path), {
      marker: "[data-row-key][data-focus-key]",
      settleMs: 1000,
    });
    // The rows are walked as drawn, so every row must be drawn first: no
    // section still loading its first page (it holds its rows' room as a
    // page placeholder until they land, then they join the walk).
    await page.waitForFunction(
      () => document.querySelector("[data-page-placeholder]") === null,
    );
    const at = await probe(page);
    r.ok(
      `${surface.name}: one Tab stop among its rows`,
      at.tabStops === 1,
      `${at.tabStops} of ${at.stops} stops (${at.rows} rows drawn)`,
    );
    // Focus the tab stop as Tab would land on it.
    await page.evaluate(() =>
      document
        .querySelector<HTMLElement>(
          '[data-row-key][data-focus-key][tabindex="0"]',
        )!
        .focus(),
    );
    let p = await probe(page);
    const start = p.focused;
    // The first step that went wrong, said: what was wanted, what got focus.
    let broke: string | null = null;
    for (let i = 0; i < 4; i++) {
      const before = p;
      p = await press(page, "ArrowDown");
      const next = before.keys[before.keys.indexOf(before.focused!) + 1];
      if (broke === null && (p.focused !== next || !p.focusedInView)) {
        broke = `step ${i + 1}: wanted ${next}, focused ${p.focused} (in view: ${p.focusedInView}; drawn before ${before.keys.slice(0, 8).join(" ")}, after ${p.keys.slice(0, 8).join(" ")})`;
      }
    }
    r.ok(
      `${surface.name}: ↓ moves focus row by row as drawn`,
      broke === null && p.focused !== start,
      broke ?? `from ${start} to ${p.focused}`,
    );
    p = await press(page, "ArrowUp");
    const up = p.focused;
    r.ok(
      `${surface.name}: ↑ moves back one row`,
      up !== null && up !== start && p.focusedInView,
      String(up),
    );

    p = await press(page, "End");
    await page.waitForTimeout(500);
    p = await probe(page);
    r.ok(
      // The walk's end, scrolled into view. Not asserted to be the last row
      // DRAWN, nor the scroller's end: reaching the end pages a paged list on,
      // drawing rows past it.
      `${surface.name}: End focuses the last row, scrolled into view`,
      p.focused !== null &&
        p.focusedInView &&
        (p.scrollMax <= 0 || p.scrollTop > 0) &&
        p.keys.indexOf(p.focused) > 0,
      `${p.focused} (#${p.focused === null ? -1 : p.keys.indexOf(p.focused)} of ${p.keys.length} drawn; scroll ${Math.round(p.scrollTop)}/${Math.round(p.scrollMax)})`,
    );
    p = await press(page, "Home");
    await page.waitForTimeout(500);
    p = await probe(page);
    r.ok(
      `${surface.name}: Home focuses the first row`,
      p.focused !== null && p.focused === p.keys[0] && p.focusedInView,
      String(p.focused),
    );

    // Focus survives scrolling away: the row stays mounted, ↓ continues.
    p = await press(page, "ArrowDown");
    p = await press(page, "ArrowDown");
    const held = p.focused!;
    const nextKey = p.keys[p.keys.indexOf(held) + 1];
    if (p.scrollMax > 0) {
      await scrollRows(page, 0.6);
      const away = await probe(page);
      r.ok(
        `${surface.name}: the focused row stays focused while scrolled away`,
        away.focused === held && !away.focusedInView,
        `${away.focused} in view: ${away.focusedInView}`,
      );
      p = await press(page, "ArrowDown");
      r.ok(
        `${surface.name}: ↓ after the scroll moves to the next row and reveals it`,
        p.focused === nextKey && p.focusedInView,
        `${p.focused}, wanted ${nextKey}`,
      );
    } else {
      r.ok(
        `${surface.name}: list scrolls (needed for the scroll check)`,
        false,
        "no scroll room",
      );
    }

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
