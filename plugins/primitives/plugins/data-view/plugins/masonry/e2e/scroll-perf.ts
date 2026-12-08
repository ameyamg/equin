/**
 * Scroll and zoom cost of the masonry on 3,000 tiles (the `masonry/thousands`
 * exhibit, on its stage at 1280 px), per zoom stage:
 *
 *  - a steady scroll down the whole band (scrollTop stepped each frame at
 *    `--speed` px/s), then a fling (jumps of 3 screens);
 *  - a ⌘-wheel zoom sweep, out to the contact sheet and back in.
 *
 * For each: frame intervals (p50 / p95 / max, frames over 33 ms), long
 * tasks (> 50 ms) and the tiles mounted (max) — the windowing bound.
 * Nothing is written: the exhibit's views are drafts.
 *
 *   ./equin run plugins/primitives/plugins/data-view/plugins/masonry/e2e/scroll-perf.ts \
 *     [--speed 3000] [--headed]
 */
import type { Page } from "playwright";
import {
  boot,
  numArg,
  pathUrl,
  report,
  withBrowser,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";

export const e2e = {
  kind: "tool",
  target: "build",
  writes: false,
  run: {
    manual: ["timing"],
    why: "A frame-time measurement: its numbers mean something only on a quiet host, read by a person.",
  },
} satisfies E2eScript;

const SPEED = numArg("speed", 3000);
const TILE = '[data-part="dv.masonry-tile"]';
const VIEWS = ["sheet", "grid", "large"] as const;

interface Frames {
  frames: number;
  p50: number;
  p95: number;
  max: number;
  over33: number;
  longTasks: number;
  longestTask: number;
  maxTiles: number;
}

/** Installs the frame / long-task / mounted-tile recorder on the page. */
async function startRecording(page: Page): Promise<void> {
  await page.evaluate((tile) => {
    const w = window as unknown as {
      __perf: {
        gaps: number[];
        tasks: number[];
        maxTiles: number;
        on: boolean;
      };
    };
    w.__perf = { gaps: [], tasks: [], maxTiles: 0, on: true };
    const obs = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) w.__perf.tasks.push(e.duration);
    });
    obs.observe({ type: "longtask", buffered: false });
    let last = performance.now();
    const tick = (now: number) => {
      if (!w.__perf.on) {
        obs.disconnect();
        return;
      }
      w.__perf.gaps.push(now - last);
      last = now;
      const n = document.querySelectorAll(tile).length;
      if (n > w.__perf.maxTiles) w.__perf.maxTiles = n;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, TILE);
}

async function stopRecording(page: Page): Promise<Frames> {
  return page.evaluate(() => {
    const w = window as unknown as {
      __perf: {
        gaps: number[];
        tasks: number[];
        maxTiles: number;
        on: boolean;
      };
    };
    w.__perf.on = false;
    const gaps = w.__perf.gaps.slice(1).sort((a, b) => a - b);
    const q = (p: number) =>
      gaps[Math.min(gaps.length - 1, Math.floor(p * gaps.length))] ?? 0;
    return {
      frames: gaps.length,
      p50: q(0.5),
      p95: q(0.95),
      max: gaps.at(-1) ?? 0,
      over33: gaps.filter((g) => g > 33.4).length,
      longTasks: w.__perf.tasks.length,
      longestTask: Math.max(0, ...w.__perf.tasks),
      maxTiles: w.__perf.maxTiles,
    };
  });
}

/** Finds the tiles' scroller (the document's when no box above them
 *  scrolls), so the steps below can drive it. */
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
    if (!found || found.scrollHeight <= found.clientHeight)
      throw new Error("no scroller above the masonry tiles");
    (window as unknown as { __scroller: Element }).__scroller = found;
  }, TILE);
}

/** Steady scroll to the end at `speed` px/s, one step per frame. */
async function steadyScroll(page: Page, speed: number): Promise<number> {
  return page.evaluate(
    (speed) =>
      new Promise<number>((done) => {
        const el = (window as unknown as { __scroller: HTMLElement })
          .__scroller;
        el.scrollTop = 0;
        let last = performance.now();
        const step = (now: number) => {
          el.scrollTop += (speed * (now - last)) / 1000;
          last = now;
          if (el.scrollTop + el.clientHeight >= el.scrollHeight - 1)
            done(el.scrollHeight);
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    speed,
  );
}

/** Jumps of 3 screens down then back up, one per frame. */
async function fling(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((done) => {
        const el = (window as unknown as { __scroller: HTMLElement })
          .__scroller;
        el.scrollTop = 0;
        let dir = 1;
        const step = () => {
          el.scrollTop += dir * el.clientHeight * 3;
          if (
            dir === 1 &&
            el.scrollTop + el.clientHeight >= el.scrollHeight - 1
          )
            dir = -1;
          else if (dir === -1 && el.scrollTop <= 0) return done();
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
  );
}

/** ⌘/ctrl-wheel over the band: `steps` notches of `delta` px. */
async function zoomSweep(
  page: Page,
  steps: number,
  delta: number,
): Promise<void> {
  const box = await page.locator(TILE).first().boundingBox();
  if (!box) throw new Error("no tile to zoom over");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.down("Control");
  for (let i = 0; i < steps; i++) {
    await page.mouse.wheel(0, delta);
    await page.waitForTimeout(16);
  }
  await page.keyboard.up("Control");
  await page.waitForTimeout(600);
}

/** Chrome's own busy time (CDP `Performance`: script, layout, style recalc,
 *  all tasks) between two reads — host-independent, unlike frame gaps on a
 *  headless shell. */
async function cpuMetrics(page: Page): Promise<() => Promise<string>> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  const read = async () => {
    const { metrics } = await cdp.send("Performance.getMetrics");
    const m = new Map(metrics.map((x) => [x.name, x.value]));
    return {
      script: m.get("ScriptDuration") ?? 0,
      layout: m.get("LayoutDuration") ?? 0,
      style: m.get("RecalcStyleDuration") ?? 0,
      task: m.get("TaskDuration") ?? 0,
    };
  };
  const before = await read();
  const t0 = performance.now();
  return async () => {
    const after = await read();
    const s = (performance.now() - t0) / 1000;
    const ms = (k: keyof typeof before) =>
      `${(((after[k] - before[k]) * 1000) / s).toFixed(0)}`;
    return `busy per wall second: task ${ms("task")} ms · script ${ms("script")} ms · layout ${ms("layout")} ms · style ${ms("style")} ms`;
  };
}

function line(f: Frames): string {
  return `${f.frames} frames · p50 ${f.p50.toFixed(1)} ms · p95 ${f.p95.toFixed(1)} ms · max ${f.max.toFixed(0)} ms · >33ms ${f.over33} · long tasks ${f.longTasks} (longest ${f.longestTask.toFixed(0)} ms) · tiles mounted ≤ ${f.maxTiles}`;
}

const r = report("masonry — scroll and zoom on 3,000 tiles");

await withBrowser(async (h) => {
  for (const view of VIEWS) {
    const { page } = await h.session({
      viewport: { width: 1280, height: 900 },
    });
    await boot(
      page,
      pathUrl(
        `/debug/exhibit-stage/masonry/thousands;width=1280;view.primitives.data-view.masonry.exhibit.thousands=${view}`,
      ),
      { marker: TILE, timeoutMs: 60_000, settleMs: 2000 },
    );
    await tagScroller(page);
    const total = await page.locator(TILE).count();
    r.ok(
      `${view}: windowed (${total} of 3000 tiles mounted at rest)`,
      total < 3000,
      `${total} mounted`,
    );

    await startRecording(page);
    await page.waitForTimeout(1000);
    r.note(`${view} · idle baseline (1 s): ${line(await stopRecording(page))}`);

    await startRecording(page);
    const cpu = await cpuMetrics(page);
    const height = await steadyScroll(page, SPEED);
    const steady = await stopRecording(page);
    r.note(
      `${view} · steady ${SPEED} px/s over ${Math.round(height)} px: ${line(steady)}`,
    );
    r.note(`${view} · steady: ${await cpu()}`);

    await startRecording(page);
    await fling(page);
    r.note(
      `${view} · fling (3 screens / frame): ${line(await stopRecording(page))}`,
    );

    if (view === "grid") {
      await page.evaluate(() => {
        (
          window as unknown as { __scroller: HTMLElement }
        ).__scroller.scrollTop = 4000;
      });
      await startRecording(page);
      await zoomSweep(page, 30, 10); // out to the contact sheet
      await zoomSweep(page, 30, -10); // and back in
      r.note(
        `${view} · ⌘-wheel zoom sweep (60 events): ${line(await stopRecording(page))}`,
      );
    }
    await page.close();
  }
});

await r.finish();
