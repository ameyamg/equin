/**
 * The reader's wheel moves an owned scroller exactly as it moves an unowned
 * one, however late the browser delivers the scroll event.
 *
 * Why: in Playwright's WebKit the wheel is handled with `scrollTop` already
 * moved, and its scroll event comes at the next rendering update — 300–400 ms
 * later there (~2.5 fps). The owner judged a scroll the reader's by wall
 * clock (150 ms after input), read every notch as nobody's and undid it: 30
 * notches down left an owned list at 0. Now a scroll is the reader's when
 * input happened since the last rendering update that could have delivered
 * it (reader-input's `createReaderWindow`), task-1797374219-g6rkgs.
 *
 * On `virtual-rows/owned-window` (`long` owned, `long-unowned` not), in
 * Chromium and WebKit:
 *  - down:   N wheel notches from the top move the scroller N notches;
 *  - stream: a trackpad-like stream of small wheel deltas (16 ms apart)
 *            lands at their sum;
 *  - up:     from deep, each notch up moves the first row on screen by
 *            exactly the notch (rows above first measured as they come);
 *  - long task: a 400 ms task between each wheel and the next rendering
 *            update changes nothing. This is the gap made deterministic:
 *            WebKit delivers the scroll event at that late update (seen at
 *            300–400 ms on a loaded host, 15 ms on an idle one), and Chromium
 *            under load gets the same delay;
 *  - late wheel: the wheel's scroll delivered BEFORE its wheel event. In
 *            WebKit the scrolling thread scrolls, then posts two main-thread
 *            tasks — one scheduling the rendering update that fires
 *            `scroll`, one dispatching the DOM `wheel` — and nothing orders
 *            them (EventDispatcher.cpp, ThreadedScrollingTree.cpp): when the
 *            update runs first, the owner saw a scroll no input explained
 *            and wrote it back before the wheel came. Seen once in a loaded
 *            run (900 px owned for 1000 unowned, task-1797555537-ilgm6l);
 *            no real input reproduces it on demand, so the page makes that
 *            order itself: the wheel event made, the offset moved, a frame
 *            rendered, then the wheel dispatched;
 *  - end:    notches past the end leave the scroller at its end: no frame
 *            shows it past the end or its scroll height grown (the
 *            overscroll bounce once hung its end anchor in the owner's room
 *            marker, which the owner then moved: 354 px into an empty room
 *            and back, Mail's Inbox);
 *  - owned equals unowned for every case.
 *
 *   ./equin run plugins/primitives/plugins/dom/plugins/auto-scroll/e2e/wheel-delivery.ts \
 *     [--browser chromium|webkit] [--dpr 2]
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
    why: "Drives real wheel input in Chromium and WebKit and reads offsets after the browser's own frame delivery: frame timing on a loaded host can make it flaky, so it must not gate anything unattended.",
  },
} satisfies E2eScript;

const URL = pathUrl("/debug/exhibit-stage/virtual-rows/owned-window");
const VIEWPORT = { width: 1400, height: 900 };
const STAGES = ["long", "long-unowned"] as const;
const ROW = ":is([data-row], [data-row-key]:not([data-page-placeholder]))";
const NOTCH = 100;
/** Past WebKit's slowest measured frame (~410 ms) and the owner's settle. */
const LAND_MS = 1500;
/** Longer than the old wall-clock window (150 ms) by WebKit's slowest frame. */
const LONG_TASK_MS = 400;

const browsers = (arg("browser") ?? "chromium,webkit").split(",");
const dpr = Number(arg("dpr") ?? 2);
const r = report(
  "auto-scroll — the reader's wheel, however late its scroll event",
);

type Stage = (typeof STAGES)[number];

/**
 * What a failing run prints: every wheel, scroll event of the scroller and
 * write to its scrollTop (with who wrote it), in page time. A notch lost
 * (task-1797555537-ilgm6l) is the owner's when a write undoes it, WebKit's
 * or Playwright's when no wheel or no scroll came.
 */
const TRACE = `(() => {
  const t0 = performance.now();
  const log = (window.__trace = []);
  const at = () => Math.round(performance.now() - t0);
  const d = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop");
  Object.defineProperty(Element.prototype, "scrollTop", {
    configurable: true,
    get() { return d.get.call(this); },
    set(v) {
      if (this !== window.__sc) return d.set.call(this, v);
      const before = d.get.call(this);
      d.set.call(this, v);
      const by = (new Error().stack || "").split("\\n").slice(1, 4)
        .map((l) => l.trim().slice(0, 80)).join(" < ");
      log.push(at() + " write " + before + " -> " + v + " = " + d.get.call(this) + " by " + by);
    },
  });
  addEventListener("wheel", (e) => {
    if (window.__sc) log.push(at() + " wheel " + e.deltaY + " at " + window.__sc.scrollTop);
  }, { capture: true, passive: true });
  document.addEventListener("scroll", (e) => {
    if (e.target === window.__sc) log.push(at() + " scroll " + window.__sc.scrollTop);
  }, { capture: true, passive: true });
})();`;

const traceOf = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __trace: string[] }).__trace.join("\n"),
  );

async function open(page: Page, stage: Stage): Promise<void> {
  await boot(page, URL, {
    marker: `[data-stage="${stage}"] ${ROW}`,
    timeoutMs: 60_000,
    settleMs: 1000,
  });
  await page.evaluate((stage) => {
    const base = document.querySelector(`[data-stage="${stage}"]`)!;
    const sc = [...base.querySelectorAll<HTMLElement>("*")].find((el) =>
      /(auto|scroll)/.test(getComputedStyle(el).overflowY),
    );
    if (sc === undefined) throw new Error(`no scroller in stage ${stage}`);
    (window as unknown as { __sc: HTMLElement }).__sc = sc;
  }, stage);
  const b = await page.evaluate(() => {
    const r = (
      window as unknown as { __sc: HTMLElement }
    ).__sc.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.move(b.x, b.y);
}

const scrollTop = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __sc: HTMLElement }).__sc.scrollTop,
  );

/** A LONG_TASK_MS task queued after every wheel, before the next rendering update. */
async function longTasks(page: Page): Promise<void> {
  await page.evaluate((LONG_TASK_MS) => {
    window.addEventListener(
      "wheel",
      () => {
        setTimeout(() => {
          const until = performance.now() + LONG_TASK_MS;
          while (performance.now() < until) {
            /* a long task */
          }
        }, 0);
      },
      { capture: true, passive: true },
    );
  }, LONG_TASK_MS);
}

async function down(page: Page, n: number): Promise<number> {
  for (let i = 0; i < n; i++) {
    await page.mouse.wheel(0, NOTCH);
    await page.waitForTimeout(LONG_TASK_MS + 150);
  }
  await page.waitForTimeout(LAND_MS);
  return scrollTop(page);
}

async function stream(page: Page): Promise<number> {
  for (let i = 0; i < 40; i++) {
    await page.mouse.wheel(0, 25);
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(LAND_MS);
  return scrollTop(page);
}

/**
 * N notches in the order WebKit may deliver them: the wheel event is made
 * (its timeStamp is the input's), the offset moves (the scrolling thread's
 * scroll), a rendering update runs (the `scroll` event, the owner's
 * reconcile), and only then is the wheel dispatched.
 */
async function lateWheel(
  page: Page,
  n: number,
): Promise<{ top: number; painted: number[] }> {
  // Every painted frame's offset (after-layout's painted-frame watch).
  await page.evaluate(() => {
    const w = window as unknown as PaintedFramesWindow & {
      __sc: HTMLElement;
      __painted: number[];
      __stop: () => void;
    };
    w.__painted = [];
    w.__stop = w.__equinPaintedFrames.watch(
      () => w.__sc.scrollTop,
      (top) => {
        if (w.__painted.at(-1) !== top) w.__painted.push(top);
      },
    );
  });
  for (let i = 0; i < n; i++) {
    await page.evaluate(async (NOTCH) => {
      const sc = (window as unknown as { __sc: HTMLElement }).__sc;
      const wheel = new WheelEvent("wheel", {
        deltaY: NOTCH,
        bubbles: true,
        cancelable: true,
      });
      // Its scroll is the one made above: WebKit scrolls by a dispatched
      // wheel's default action too, so that is cancelled (the owner hears
      // the event in the capture phase, before this).
      sc.addEventListener("wheel", (e) => e.preventDefault(), { once: true });
      sc.scrollTop += NOTCH;
      await new Promise((frameDone) =>
        requestAnimationFrame(() => setTimeout(frameDone, 0)),
      );
      sc.dispatchEvent(wheel);
    }, NOTCH);
    await page.waitForTimeout(LONG_TASK_MS + 150);
  }
  await page.waitForTimeout(LAND_MS);
  const painted = await page.evaluate(() => {
    const w = window as unknown as { __painted: number[]; __stop: () => void };
    w.__stop();
    return w.__painted;
  });
  return { top: await scrollTop(page), painted };
}

/** At the end, 6 notches more: the furthest any painted frame went past it. */
async function pastEnd(page: Page): Promise<{ px: number; why: string }> {
  for (let i = 0; i < 12; i++) {
    await page.mouse.wheel(0, 3000);
    await page.waitForTimeout(100);
  }
  await page.waitForTimeout(LAND_MS);
  await page.evaluate(() => {
    const w = window as unknown as PaintedFramesWindow & {
      __sc: HTMLElement;
      __past: number;
      __why?: string;
      __stop: () => void;
      __frames: number;
    };
    const sc = w.__sc;
    const end = sc.scrollHeight - sc.clientHeight;
    w.__past = 0;
    w.__frames = 0;
    // Every painted frame (after-layout's painted-frame watch): measured in
    // its rendering step after the owner's write, handed over after paint.
    w.__stop = w.__equinPaintedFrames.watch(
      () => ({
        top: sc.scrollTop,
        height: sc.scrollHeight - sc.clientHeight,
        roomTop:
          sc.querySelector<HTMLElement>("[data-scroll-room]")?.style.top ??
          "none",
      }),
      (f) => {
        w.__frames++;
        const past = Math.max(f.top - end, f.height - end);
        if (past > w.__past) {
          w.__past = past;
          w.__why = `top ${f.top - end}, height ${f.height - end}, room top ${f.roomTop}`;
        }
      },
    );
  });
  for (let i = 0; i < 6; i++) {
    await page.mouse.wheel(0, NOTCH);
    await page.waitForTimeout(LONG_TASK_MS + 150);
  }
  await page.waitForTimeout(LAND_MS);
  return page.evaluate(() => {
    const w = window as unknown as {
      __past: number;
      __stop: () => void;
      __why?: string;
      __frames: number;
    };
    w.__stop();
    // No frame handed over would pass with nothing judged.
    if (w.__frames === 0) throw new Error("pastEnd: no painted frame watched");
    return { px: Math.round(w.__past), why: w.__why ?? "" };
  });
}

/** From deep, each notch up: how far the watched row moved, against the notch. */
async function up(page: Page): Promise<string[]> {
  for (let i = 0; i < 30; i++) {
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(60);
  }
  await page.waitForTimeout(LAND_MS);
  const watch = () =>
    page.evaluate((ROW) => {
      const w = window as unknown as { __sc: HTMLElement; __w?: string };
      const sc = w.__sc;
      const v = sc.getBoundingClientRect();
      if (w.__w === undefined) {
        const el = [...sc.querySelectorAll<HTMLElement>(ROW)].find(
          (e) => e.getBoundingClientRect().top >= v.top + 80,
        );
        if (el === undefined) throw new Error("no row on screen");
        const attr = el.hasAttribute("data-row") ? "data-row" : "data-row-key";
        w.__w = `[${attr}="${el.getAttribute(attr)}"]`;
      }
      const el = sc.querySelector<HTMLElement>(w.__w);
      return { top: el?.getBoundingClientRect().top ?? null, st: sc.scrollTop };
    }, ROW);
  let prev = await watch();
  const off: string[] = [];
  for (let i = 0; i < 8; i++) {
    await page.mouse.wheel(0, -NOTCH);
    await page.waitForTimeout(LAND_MS / 2);
    const now = await watch();
    const want = Math.min(NOTCH, prev.st);
    const moved =
      now.top === null || prev.top === null ? NaN : now.top - prev.top;
    if (!(Math.abs(moved - want) <= 1))
      off.push(`notch ${i + 1}: ${moved.toFixed(1)} want ${want}`);
    prev = now;
  }
  return off;
}

async function run(label: string, openPage: () => Promise<Page>) {
  const newPage = async () => {
    const page = await openPage();
    await installPaintedFramesOnPage(page);
    await page.addInitScript(TRACE);
    return page;
  };
  const results: Record<string, Record<Stage, number>> = {
    down: {} as never,
    stream: {} as never,
    "long task": {} as never,
    "late wheel": {} as never,
    end: {} as never,
  };
  for (const stage of STAGES) {
    const at = (c: string) => `${label} ${c} — ${stage}`;
    let page = await newPage();
    await open(page, stage);
    results.down![stage] = await down(page, 10);
    const downOk = Math.abs(results.down![stage] - 10 * NOTCH) <= 1;
    r.ok(
      at("down: 10 notches move 10 notches"),
      downOk,
      `scrollTop ${results.down![stage]} want ${10 * NOTCH}` +
        (downOk ? "" : `\n${await traceOf(page)}`),
    );
    await page.close();

    page = await newPage();
    await open(page, stage);
    results.stream![stage] = await stream(page);
    r.ok(
      at("stream: 40 × 25 px land at 1000"),
      Math.abs(results.stream![stage] - 1000) <= 1,
      `scrollTop ${results.stream![stage]} want 1000`,
    );
    await page.close();

    page = await newPage();
    await open(page, stage);
    const off = await up(page);
    r.ok(
      at("up: each notch moves the row on screen by the notch"),
      off.length === 0,
      off.join("; "),
    );
    await page.close();

    page = await newPage();
    await open(page, stage);
    const late = await lateWheel(page, 5);
    results["late wheel"]![stage] = late.top;
    const lateOk = Math.abs(late.top - 5 * NOTCH) <= 1;
    r.ok(
      at("late wheel: 5 scrolls delivered before their wheel move 5 notches"),
      lateOk,
      `scrollTop ${results["late wheel"]![stage]} want ${5 * NOTCH}` +
        (lateOk ? "" : `\n${await traceOf(page)}`),
    );
    // The write-back is never painted after the scroll it undid: the
    // reader sees each notch land a frame late, never land and go back.
    const back = late.painted.findIndex(
      (t, i) => i > 0 && t < late.painted[i - 1]!,
    );
    r.ok(
      at("late wheel: no painted frame goes back"),
      back === -1,
      `painted offsets: ${late.painted.join(", ")}`,
    );
    await page.close();

    page = await newPage();
    await open(page, stage);
    const end = await pastEnd(page);
    results.end![stage] = end.px;
    r.ok(
      at("end: notches past the end move nothing past it"),
      end.px <= 1,
      `${end.px} px past the end (${end.why})`,
    );
    await page.close();

    page = await newPage();
    await open(page, stage);
    await longTasks(page);
    results["long task"]![stage] = await down(page, 5);
    const longOk = Math.abs(results["long task"]![stage] - 5 * NOTCH) <= 1;
    r.ok(
      at(
        `long task: a ${LONG_TASK_MS} ms task before each update, 5 notches move 5`,
      ),
      longOk,
      `scrollTop ${results["long task"]![stage]} want ${5 * NOTCH}` +
        (longOk ? "" : `\n${await traceOf(page)}`),
    );
    await page.close();
  }
  for (const [c, by] of Object.entries(results))
    r.ok(
      `${label} ${c}: owned equals unowned`,
      Math.abs(by.long - by["long-unowned"]) <= 1,
      `owned ${by.long}, unowned ${by["long-unowned"]}`,
    );
}

if (browsers.includes("chromium"))
  await withBrowser(async (h) => {
    await run(
      `chromium @${dpr}x`,
      async () =>
        (await h.session({ viewport: VIEWPORT, deviceScaleFactor: dpr })).page,
    );
  });

if (browsers.includes("webkit")) {
  const browser = await webkit.launch();
  try {
    await run(`webkit @${dpr}x`, async () => {
      const ctx = await browser.newContext({
        viewport: VIEWPORT,
        deviceScaleFactor: dpr,
      });
      return ctx.newPage();
    });
  } finally {
    await browser.close();
  }
}

await r.finish();
