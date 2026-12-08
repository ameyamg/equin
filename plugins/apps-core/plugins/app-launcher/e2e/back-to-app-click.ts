// What one click on the launcher's "Back to <app>" costs (report-1796597581-e8nnxm):
// opens Sonata in the demo's Desktop (default /about/demo/at/desktop/sonata),
// takes its window full screen, hovers the launcher and clicks "Back to
// Desktop", and prints per round the click's Event Timing duration,
// the long-animation-frame split (script, forced style/layout inside the
// scripts, the frame's own style/layout) and how many checkVisibility calls
// ran inside the click's task and how long they took.
//
// Usage:
//   ./equin run plugins/apps-core/plugins/app-launcher/e2e/back-to-app-click.ts \
//     [--path /about/demo/at/desktop/sonata] [--rounds 5] [--viewport 1440x900]

import {
  arg,
  numArg,
  pageUrl,
  withBrowser,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import { z } from "zod";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";

export const e2e = {
  kind: "tool",
  target: "build",
  writes: false,
  run: {
    manual: ["timing"],
    why: "Click-latency measurement for a person to read; depends on host load.",
  },
} satisfies E2eScript;

const url = pageUrl(arg("path", "/about/demo/at/desktop/sonata"));
const rounds = numArg("rounds", 5);
const stub = arg("stub", "") === "1";
const [vw, vh] = arg("viewport", "1440x900").split("x").map(Number);

const RoundSchema = z.object({
  eventMs: z.number(),
  frameMs: z.number(),
  scriptMs: z.number(),
  forcedMs: z.number(),
  frameStyleLayoutMs: z.number(),
  checkVisibilityCalls: z.number(),
  checkVisibilityMs: z.number(),
});
type Round = z.infer<typeof RoundSchema>;

const results: Round[] = await withBrowser(async (h) => {
  const { page } = await h.session({
    viewport: { width: vw ?? 1440, height: vh ?? 900 },
  });
  const out: Round[] = [];
  for (let i = 0; i < rounds; i++) {
    await page.goto(url, { waitUntil: "load" });
    const full = page.getByRole("button", { name: "Full screen" }).first();
    await full.waitFor({ timeout: 60_000 });
    await page.waitForTimeout(2000);
    await full.click();
    const launcher = page.locator('button[aria-label="All apps"]').first();
    const back = page
      .getByRole("button", { name: /^Back to Desktop$/ })
      .first();
    // The launcher opens on hover once its app has settled: move away and
    // back until the menu shows.
    for (let tries = 0; !(await back.isVisible()); tries++) {
      if (tries === 10) throw new Error("launcher menu never opened");
      await page.mouse.move(700, 450);
      await launcher.hover();
      await page.waitForTimeout(1000);
    }
    await page.waitForTimeout(1500);
    await page.evaluate((stub) => {
      const w = window as unknown as Record<string, unknown>;
      const rec = { event: 0, loafs: [] as unknown[], cv: 0, cvMs: 0 };
      w.__btc = rec;
      const orig = HTMLElement.prototype.checkVisibility;
      HTMLElement.prototype.checkVisibility = function (o) {
        const t = performance.now();
        const r = stub ? true : orig.call(this, o);
        rec.cv++;
        rec.cvMs += performance.now() - t;
        return r;
      };
      new PerformanceObserver((list) => {
        for (const e of list.getEntries())
          if (
            e.name === "click" ||
            e.name === "pointerdown" ||
            e.name === "pointerup"
          )
            rec.event = Math.max(rec.event, e.duration);
      }).observe({
        type: "event",
        durationThreshold: 16,
      } as PerformanceObserverInit);
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) rec.loafs.push(e.toJSON());
      }).observe({ type: "long-animation-frame" });
    }, stub);
    await back.click();
    await page.waitForTimeout(2000);
    const raw = await page.evaluate(() => {
      const rec = (window as unknown as Record<string, unknown>).__btc as {
        event: number;
        loafs: {
          duration: number;
          renderStart: number;
          styleAndLayoutStart: number;
          startTime: number;
          scripts: { duration: number; forcedStyleAndLayoutDuration: number }[];
        }[];
        cv: number;
        cvMs: number;
      };
      const worst = [...rec.loafs].sort((a, b) => b.duration - a.duration)[0];
      return {
        eventMs: rec.event,
        frameMs: worst?.duration ?? 0,
        scriptMs: worst ? worst.scripts.reduce((s, x) => s + x.duration, 0) : 0,
        forcedMs: worst
          ? worst.scripts.reduce(
              (s, x) => s + x.forcedStyleAndLayoutDuration,
              0,
            )
          : 0,
        frameStyleLayoutMs: worst
          ? worst.startTime + worst.duration - worst.styleAndLayoutStart
          : 0,
        checkVisibilityCalls: rec.cv,
        checkVisibilityMs: rec.cvMs,
      };
    });
    out.push(RoundSchema.parse(raw));
  }
  return out;
});

const f = (n: number) => n.toFixed(0).padStart(6);
console.log("round  event  frame script forced frameSL  cvCalls  cvMs");
results.forEach((r, i) =>
  console.log(
    `${String(i + 1).padStart(5)} ${f(r.eventMs)} ${f(r.frameMs)} ${f(r.scriptMs)} ${f(r.forcedMs)} ${f(r.frameStyleLayoutMs)} ${String(r.checkVisibilityCalls).padStart(8)} ${f(r.checkVisibilityMs)}`,
  ),
);
