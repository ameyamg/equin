/**
 * The keyboard reaches a ui-kit `ScrollArea` that has something to scroll, in
 * Chromium and WebKit, and the scroll owner takes the keys' scrolls as the
 * reader's.
 *
 * Why: ScrollArea was base-ui's, whose viewport set `tabindex="0"` while it
 * overflowed. Made a native owned scroller (task-1797538702-36e1fl), it lost
 * that: Chrome makes a scroller with no focusable child a Tab stop by itself,
 * Safari never does — a list of text Safari's keyboard could not reach. Now
 * ScrollArea sets the Tab stop itself while it overflows.
 *
 * On `surface-parts/nested-scroller` (its ScrollArea of text, owned), at 1x
 * and 2x:
 *  - stop:     the overflowing ScrollArea has `tabindex="0"`;
 *  - tab:      after a wheel moved it, Tab reaches it from the page's start
 *              (within MAX_TABS presses: Chromium stops on every button), and
 *              no painted frame from the Tab on shows it moved (the focus
 *              arms the owner's reader window: nothing may be written then).
 *              Red without the Tab stop in WebKit only: Chrome makes such a
 *              scroller a Tab stop by itself;
 *  - pagedown: PageDown scrolls it down, and it stays (no painted frame after
 *              shows it put back);
 *  - arrowup:  ArrowUp scrolls it up, and it stays;
 *  - home:     Home takes it to its top.
 *
 *   ./equin run plugins/primitives/plugins/css/plugins/ui-kit/e2e/scroll-area-keyboard.ts \
 *     [--browser chromium|webkit] [--dpr 1|2]
 */
import { webkit, type Page } from "playwright";
import {
  arg,
  boot,
  pathUrl,
  report,
  withBrowser,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";
import {
  installPaintedFramesOnPage,
  type PaintedFramesWindow,
} from "@plugins/primitives/plugins/dom/plugins/after-layout/e2e";

export const e2e = {
  kind: "test",
  target: "build",
  writes: false,
  run: {
    manual: ["timing"],
    why: "Drives real keys in Chromium and WebKit and reads offsets after the browser's own frame delivery: frame timing on a loaded host can make it flaky, so it must not gate anything unattended.",
  },
} satisfies E2eScript;

const URL = pathUrl("/debug/exhibit-stage/surface-parts/nested-scroller");
const VIEWPORT = { width: 900, height: 700 };
const AREA = '[data-slot="scroll-area"]';
/** Past WebKit's slowest measured frame (~410 ms) and the owner's settle. */
const LAND_MS = 1500;
/** Tab stops before the area: the stage's chrome and buttons in Chromium. */
const MAX_TABS = 100;
/**
 * How long a scroll key is held. WebKit drops a keyboard scroll now and then
 * when the keyup follows its keydown at once (seen on a plain unowned
 * `overflow: auto` box too, the owner writing nothing): a held key scrolls.
 */
const HOLD_MS = 40;

const browsers = (arg("browser") ?? "chromium,webkit").split(",");
const dprs = (arg("dpr") ?? "1,2").split(",").map(Number);
const r = report("ui-kit — a ScrollArea the keyboard reaches and scrolls");

type W = PaintedFramesWindow & {
  __tops: number[];
  __stop?: () => void;
};

/** Start recording the area's offset in every painted frame. */
async function watch(page: Page): Promise<void> {
  await page.evaluate((sel) => {
    const w = window as unknown as W;
    const sc = document.querySelector<HTMLElement>(sel)!;
    w.__stop?.();
    w.__tops = [];
    w.__stop = w.__equinPaintedFrames.watch(
      () => sc.scrollTop,
      (top) => w.__tops.push(top),
    );
  }, AREA);
}

/** Stop recording: the offsets painted, and the offset now. */
async function frames(page: Page): Promise<{ tops: number[]; now: number }> {
  return page.evaluate((sel) => {
    const w = window as unknown as W;
    w.__stop?.();
    w.__stop = undefined;
    const now = document.querySelector<HTMLElement>(sel)!.scrollTop;
    if (w.__tops.length === 0) throw new Error("no painted frame watched");
    return { tops: w.__tops, now };
  }, AREA);
}

const spread = (tops: number[]) =>
  `${Math.min(...tops).toFixed(1)}..${Math.max(...tops).toFixed(1)}`;

async function run(label: string, page: Page): Promise<void> {
  await installPaintedFramesOnPage(page);
  await boot(page, URL, { marker: AREA, timeoutMs: 60_000 });
  const area = page.locator(AREA);

  // stop
  await page.waitForTimeout(LAND_MS);
  const tab = await area.getAttribute("tabindex");
  r.ok(
    `${label} stop: an overflowing ScrollArea is a Tab stop`,
    tab === "0",
    `tabindex ${tab}`,
  );

  // tab: moved by the reader first, so a focus scroll would show.
  const box = (await area.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 40);
  await page.waitForTimeout(LAND_MS);
  const before = await area.evaluate((el) => el.scrollTop);
  await page.mouse.move(0, 0);
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await watch(page);
  let presses = 0;
  while (presses < MAX_TABS) {
    await page.keyboard.press("Tab");
    presses++;
    if (await area.evaluate((el) => el === document.activeElement)) break;
  }
  await page.waitForTimeout(LAND_MS);
  const focused = await area.evaluate((el) => el === document.activeElement);
  const t = await frames(page);
  r.ok(
    `${label} tab: Tab reaches it`,
    focused,
    `${presses} presses, focused ${focused}`,
  );
  r.ok(
    `${label} tab: the focus does not move it`,
    before > 0 && t.tops.every((top) => Math.abs(top - before) <= 0.5),
    `wheel left it at ${before}; painted ${spread(t.tops)}`,
  );

  // pagedown / arrowup / home: each scroll stays where the key put it.
  const key = async (k: string) => {
    await watch(page);
    await page.keyboard.down(k);
    await page.waitForTimeout(HOLD_MS);
    await page.keyboard.up(k);
    await page.waitForTimeout(LAND_MS);
    return frames(page);
  };
  const down = await key("PageDown");
  r.ok(
    `${label} pagedown: scrolls down and stays`,
    down.now > before + 10 &&
      down.tops.at(-1) === down.now &&
      Math.max(...down.tops) <= down.now + 0.5,
    `from ${before} to ${down.now}; painted ${spread(down.tops)}`,
  );
  const up = await key("ArrowUp");
  r.ok(
    `${label} arrowup: scrolls up and stays`,
    up.now < down.now && Math.min(...up.tops) >= up.now - 0.5,
    `from ${down.now} to ${up.now}; painted ${spread(up.tops)}`,
  );
  const home = await key("Home");
  r.ok(`${label} home: to its top`, home.now === 0, `at ${home.now}`);
  await page.close();
}

if (browsers.includes("chromium"))
  await withBrowser(async (h) => {
    for (const dpr of dprs)
      await run(
        `chromium @${dpr}x`,
        (await h.session({ viewport: VIEWPORT, deviceScaleFactor: dpr })).page,
      );
  });

if (browsers.includes("webkit")) {
  const browser = await webkit.launch();
  try {
    for (const dpr of dprs) {
      const ctx = await browser.newContext({
        viewport: VIEWPORT,
        deviceScaleFactor: dpr,
      });
      try {
        await run(`webkit @${dpr}x`, await ctx.newPage());
      } finally {
        await ctx.close();
      }
    }
  } finally {
    await browser.close();
  }
}

await r.finish();
