/**
 * The masonry under live changes, in a real browser (the `masonry/live`
 * exhibit, on its stage at 1280 px): pictures arriving at the head and
 * removed, at the top and scrolled down.
 *
 *  - at the top, new pictures show at the band's top, every other tile keeps
 *    its column and each column slides as one (the top stays flush);
 *  - scrolled down, new pictures at the head, the newest removed, and a
 *    picture on screen clicked away move nothing on screen but the clicked
 *    picture's own column below it;
 *  - back at the top, removing the newest closes its column up.
 *
 * Like every run, it is recorded; with `--out <prefix>` (a path under your
 * scratch dir) it also writes a screenshot per step. Nothing is written to the app: the
 * exhibit's rows are its own state.
 *
 *   ./equin run plugins/primitives/plugins/data-view/plugins/masonry/e2e/live-inserts.ts \
 *     [--exhibit masonry/live-owned] [--out "$EQUIN_SCRATCH/masonry-live"]
 *
 * `--exhibit masonry/live-owned` runs the same steps in a scroller the scroll
 * owner owns (the band its region, writing nothing itself). There the run
 * scrolls as a reader does (the mouse wheel): an offset written by a script
 * is no reader's, and the owner puts its position back.
 */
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
  run: "auto",
} satisfies E2eScript;

const TILE = '[data-part="dv.masonry-tile"]';
const out = arg("out");
const EXHIBIT = arg("exhibit") ?? "masonry/live";

type Boxes = Record<string, { top: number; left: number; bottom: number }>;

/** Every drawn tile's box on screen, by row key. */
function tiles(page: Page): Promise<Boxes> {
  return page.evaluate(() => {
    const outBoxes: Record<
      string,
      { top: number; left: number; bottom: number }
    > = {};
    for (const el of document.querySelectorAll(
      "[data-placed-region] [data-row-key]",
    )) {
      const r = el.getBoundingClientRect();
      outBoxes[el.getAttribute("data-row-key")!] = {
        top: Math.round(r.top * 10) / 10,
        left: Math.round(r.left),
        bottom: Math.round(r.bottom * 10) / 10,
      };
    }
    return outBoxes;
  });
}

/** Clicks a button by its text WITHOUT scrolling it into view (a reader
 *  scrolled down stays where they are). */
async function press(page: Page, label: string): Promise<void> {
  await page.evaluate((label) => {
    const b = [...document.querySelectorAll("button")].find(
      (x) => x.textContent?.trim() === label,
    );
    if (!b) throw new Error(`no button "${label}"`);
    b.click();
  }, label);
  await page.waitForTimeout(400);
}

/** Finds the tiles' scroller (the document's when no box above them scrolls). */
async function tagScroller(page: Page): Promise<void> {
  await page.evaluate((tile) => {
    let el = document.querySelector(tile)?.parentElement ?? null;
    let found: Element | null = null;
    while (el && !found) {
      const s = getComputedStyle(el);
      if (
        /(auto|scroll)/.test(s.overflowY) &&
        el.scrollHeight > el.clientHeight
      )
        found = el;
      el = el.parentElement;
    }
    found ??= document.scrollingElement;
    if (!found) throw new Error("no scroller above the masonry tiles");
    (window as unknown as { __scroller: Element }).__scroller = found;
  }, TILE);
}

function scrollerTop(page: Page): Promise<{ top: number; owned: boolean }> {
  return page.evaluate(() => {
    const el = (window as unknown as { __scroller: HTMLElement }).__scroller;
    return {
      top: el.scrollTop,
      owned: el.hasAttribute("data-scroll-owned"),
    };
  });
}

/** Scrolls to about `top`: written on an unowned scroller, by the wheel (a
 *  reader's input) on an owned one, stopping at the first step past it. */
async function scrollTo(page: Page, top: number): Promise<number> {
  const { owned } = await scrollerTop(page);
  if (!owned)
    return page.evaluate((top) => {
      const el = (window as unknown as { __scroller: HTMLElement }).__scroller;
      el.scrollTop = top;
      return el.scrollTop;
    }, top);
  await page.mouse.move(640, 600);
  for (let i = 0; i < 200; i++) {
    const at = (await scrollerTop(page)).top;
    if (top === 0 ? at === 0 : Math.abs(at - top) < 120) break;
    await page.mouse.wheel(0, Math.max(-400, Math.min(400, top - at)));
    await page.waitForTimeout(60);
  }
  // Settled: the owner chooses its anchor once the reader's scroll ends.
  await page.waitForTimeout(300);
  return (await scrollerTop(page)).top;
}

/** The tiles of `before` on screen (top within the 900 px viewport). */
function onScreen(b: Boxes): string[] {
  // Straddling the screen's top edge counts: it is partly seen.
  return Object.keys(b).filter((k) => b[k]!.bottom > 0 && b[k]!.top < 900);
}

/** Tiles of `keys` whose box changed between `a` and `b` (or vanished). */
function movedOf(a: Boxes, b: Boxes, keys: string[]): string[] {
  return keys.filter(
    (k) =>
      b[k] === undefined ||
      Math.abs(b[k]!.top - a[k]!.top) > 0.5 ||
      b[k]!.left !== a[k]!.left,
  );
}

const r = report(`masonry — live inserts and removals (${EXHIBIT})`);

await withBrowser(async (h) => {
  const { page } = await h.session({ viewport: { width: 1280, height: 900 } });
  await boot(page, pathUrl(`/debug/exhibit-stage/${EXHIBIT};width=1280`), {
    marker: TILE,
    timeoutMs: 60_000,
    settleMs: 2000,
  });
  await tagScroller(page);
  let shot = 0;
  const snap = async (name: string) => {
    if (out === undefined) return;
    const path = `${out}-${++shot}-${name}.png`;
    await page.screenshot({ path });
    console.log(`wrote ${path}`);
  };
  await snap("start");

  // At the top: four new pictures show at the band's top.
  {
    const a = await tiles(page);
    await press(page, "Generate 4");
    const b = await tiles(page);
    const news = ["new0", "new1", "new2", "new3"];
    r.ok(
      "at the top: the new pictures are drawn",
      news.every((k) => b[k]),
    );
    const keys = Object.keys(a).filter((k) => b[k]);
    // Each column slides as one: by the new pictures it took, or not at all.
    const took = new Set(news.map((k) => b[k]?.left));
    const slide = new Map<number, number>();
    const off = keys.filter((k) => {
      if (b[k]!.left !== a[k]!.left) return true;
      const d = Math.round(b[k]!.top - a[k]!.top);
      const col = a[k]!.left;
      if (!slide.has(col)) slide.set(col, d);
      return d !== slide.get(col) || d > 0 !== took.has(col);
    });
    r.ok(
      "at the top: every other tile kept its column, each column sliding as one",
      off.length === 0,
      off.join(", "),
    );
    const firsts = new Map<number, number>();
    for (const k of Object.keys(b)) {
      const col = b[k]!.left;
      firsts.set(col, Math.min(firsts.get(col) ?? Infinity, b[k]!.top));
    }
    r.ok(
      "at the top: the band's top stays flush",
      new Set([...firsts.values()].map(Math.round)).size === 1,
      JSON.stringify([...firsts.values()]),
    );
    await snap("top-after-generate-4");
  }

  // Scrolled down: nothing on screen moves.
  await scrollTo(page, 1600);
  await page.waitForTimeout(500);
  await snap("scrolled");
  for (const step of ["Generate 1", "Generate 4", "Remove newest"]) {
    const a = await tiles(page);
    const seen = onScreen(a);
    await press(page, step);
    const b = await tiles(page);
    const moved = movedOf(a, b, seen);
    r.ok(
      `scrolled down, ${step}: none of the ${seen.length} tiles on screen moved`,
      seen.length > 0 && moved.length === 0,
      moved.join(", "),
    );
    await snap(`scrolled-after-${step.toLowerCase().replace(/ /g, "-")}`);
  }

  // A picture on screen clicked away: only its column under it moves.
  {
    const a = await tiles(page);
    const seen = onScreen(a).filter((k) => a[k]!.top > 200 && a[k]!.top < 500);
    const victim = seen[0]!;
    await page.evaluate((key) => {
      const el = document.querySelector<HTMLElement>(
        `[data-placed-region] [data-row-key="${key}"] [role="button"]`,
      );
      el!.click();
    }, victim);
    await page.waitForTimeout(400);
    const b = await tiles(page);
    r.ok("clicked picture is removed", b[victim] === undefined, victim);
    const others = onScreen(a).filter(
      (k) =>
        k !== victim &&
        !(a[k]!.left === a[victim]!.left && a[k]!.top > a[victim]!.top),
    );
    const moved = movedOf(a, b, others);
    r.ok(
      "a picture removed on screen moves only its own column under it",
      moved.length === 0,
      moved.join(", "),
    );
    await snap("after-click-remove");
  }

  // Back at the top. The edits made scrolled down left room at some
  // columns' tops. Removing the newest closes its own column up; no other
  // column moves. Then a new picture arriving at the head closes every
  // column up to the band's top.
  await scrollTo(page, 0);
  await page.waitForTimeout(500);
  {
    const a = await tiles(page);
    const newest = Object.keys(a)
      .filter((k) => k.startsWith("new"))
      .sort((x, y) => Number(y.slice(3)) - Number(x.slice(3)))[0]!;
    await press(page, "Remove newest");
    const b = await tiles(page);
    r.ok("at the top, Remove newest: it is gone", b[newest] === undefined);
    const col = a[newest]!.left;
    const keys = onScreen(a).filter((k) => k !== newest && b[k]);
    const rest = keys.filter((k) => a[k]!.left !== col);
    r.ok(
      "at the top, Remove newest: the other columns stay",
      movedOf(a, b, rest).length === 0,
      movedOf(a, b, rest).join(", "),
    );
    const lifted = keys.filter((k) => a[k]!.left === col);
    r.ok(
      "at the top, Remove newest: its column closed up",
      lifted.length > 0 && lifted.every((k) => b[k]!.top < a[k]!.top),
    );
    await snap("top-after-remove-newest");
  }
  {
    const a = await tiles(page);
    await press(page, "Generate 1");
    const b = await tiles(page);
    // Windowed: a flush may mount more tiles; count the new picture only.
    const added = Object.keys(b).filter((k) => !a[k] && k.startsWith("new"));
    r.ok(
      "at the top, Generate 1: the new picture is drawn",
      added.length === 1,
    );
    const slide = new Map<number, number>();
    const off = Object.keys(a).filter((k) => {
      if (!b[k]) return false;
      if (b[k]!.left !== a[k]!.left) return true;
      const d = Math.round(b[k]!.top - a[k]!.top);
      if (!slide.has(a[k]!.left)) slide.set(a[k]!.left, d);
      return d !== slide.get(a[k]!.left);
    });
    r.ok(
      "at the top, Generate 1: every tile kept its column, each column sliding as one",
      off.length === 0,
      off.join(", "),
    );
    const firsts = new Map<number, number>();
    for (const k of Object.keys(b)) {
      const c = b[k]!.left;
      firsts.set(c, Math.min(firsts.get(c) ?? Infinity, b[k]!.top));
    }
    r.ok(
      "at the top, Generate 1: the band's top is flush again",
      new Set([...firsts.values()].map(Math.round)).size === 1,
      JSON.stringify([...firsts.values()]),
    );
    await snap("top-after-generate-1");
  }
  await page.close();
});

await r.finish();
