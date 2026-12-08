// What a finger dragging the Places phone sheet costs per frame: drags the
// list sheet's grabber up and down with synthesized touches (CDP, one move per
// 16 ms) under a 4× CPU throttle, records a Chrome trace, and prints per
// variant the frame intervals (rAF) and the main thread's style / layout /
// paint work during the drag — UpdateLayoutTree's element count included.
//
// Variants (--variants, comma-separated): `base` as shipped; `noinherit`
// registers `--sheet-offset` as a non-inherited property first (the sheet's
// subtree no longer restyles when it changes). Read-only.
//
// Usage:
//   ./equin run plugins/apps/plugins/places/plugins/places-map/e2e/sheet-drag-perf.ts \
//     [--variants base,noinherit] [--throttle 4] [--out "$EQUIN_SCRATCH/drag"]

import { writeFileSync } from "node:fs";
import {
  arg,
  numArg,
  pathUrl,
  withBrowser,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";

export const e2e = {
  kind: "tool",
  target: "build",
  writes: false,
  run: {
    manual: ["accounts", "timing"],
    why: "Needs the user's own places and the Google Maps key; frame times depend on host load.",
  },
} satisfies E2eScript;

const variants = arg("variants", "base,noinherit").split(",");
const throttle = numArg("throttle", 4);
const out = arg("out", "/tmp/sheet-drag");

interface Ev {
  name: string;
  ph: string;
  ts: number;
  dur?: number;
  tdur?: number;
  pid: number;
  tid: number;
  args?: { name?: string; elementCount?: number; data?: unknown };
}

const NO_INHERIT = `@property --sheet-offset { syntax: "<length>"; inherits: false; initial-value: 0px; }`;

await withBrowser(async (h) => {
  for (const variant of variants) {
    const { page } = await h.session({
      viewport: { width: 390, height: 844 },
      colorScheme: "light",
      touch: true,
    });
    await page.goto(pathUrl("/places"));
    await page.getByPlaceholder("Search or add places").waitFor({
      timeout: 120_000,
    });
    const grab = page.getByRole("button", { name: "Raise the sheet" });
    await grab.waitFor({ timeout: 120_000 });
    await page.waitForTimeout(8000);
    if (variant === "noinherit")
      await page.addStyleTag({ content: NO_INHERIT });
    const elements = await page.evaluate(() => {
      const s = document.querySelector("[data-detent-sheet]");
      return {
        page: document.querySelectorAll("*").length,
        sheet: s?.querySelectorAll("*").length ?? -1,
      };
    });
    const box = await grab.boundingBox();
    if (box === null) throw new Error("no grabber box");
    const x = box.x + box.width / 2;
    const y0 = box.y + box.height / 2;

    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });
    const events: Ev[] = [];
    cdp.on("Tracing.dataCollected", (e) => {
      for (const raw of e.value) events.push(raw as unknown as Ev);
    });
    const done = new Promise<void>((r) =>
      cdp.once("Tracing.tracingComplete", () => r()),
    );
    await cdp.send("Tracing.start", {
      categories: [
        "devtools.timeline",
        "disabled-by-default-devtools.timeline",
        "blink.user_timing",
        "benchmark",
      ].join(","),
      transferMode: "ReportEvents",
    });
    // Frame intervals while the drag runs, from the page's own rAF.
    await page.evaluate(() => {
      const w = window as unknown as { __frames: number[]; __stop: boolean };
      w.__frames = [];
      w.__stop = false;
      const tick = (t: number) => {
        w.__frames.push(t);
        if (!w.__stop) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    const mark = (name: string) =>
      page.evaluate((n) => performance.mark(n), name);
    await mark("drag-start");
    // Two round trips: up 400px and back down, 40 moves each, at 60 Hz.
    for (let round = 0; round < 2; round++) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x, y: y0 }],
      });
      for (const dir of [-1, 1]) {
        for (let i = 1; i <= 40; i++) {
          const dy = dir < 0 ? -10 * i : -400 + 10 * i;
          await cdp.send("Input.dispatchTouchEvent", {
            type: "touchMove",
            touchPoints: [{ x, y: y0 + dy }],
          });
          await new Promise((r) => setTimeout(r, 16));
        }
      }
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
      await page.waitForTimeout(600);
    }
    await mark("drag-end");
    const frames = await page.evaluate(() => {
      const w = window as unknown as { __frames: number[]; __stop: boolean };
      w.__stop = true;
      return w.__frames;
    });
    await cdp.send("Tracing.end");
    await done;
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    writeFileSync(
      `${out}-${variant}.json`,
      JSON.stringify({ traceEvents: events }),
    );

    const gaps = frames.slice(1).map((t, i) => t - frames[i]!);
    gaps.sort((a, b) => a - b);
    const pct = (p: number) =>
      gaps[Math.floor((gaps.length - 1) * p)]!.toFixed(1);
    const over = gaps.filter((g) => g > 20).length;

    const main = events.find(
      (e) => e.name === "thread_name" && e.args?.name === "CrRendererMain",
    );
    const onMain = events.filter(
      (e) => main && e.pid === main.pid && e.tid === main.tid && e.ph === "X",
    );
    const sum = (name: string) => {
      const xs = onMain.filter((e) => e.name === name);
      return {
        n: xs.length,
        ms: xs.reduce((s, e) => s + (e.dur ?? 0), 0) / 1000,
      };
    };
    const recalcs = onMain.filter((e) => e.name === "UpdateLayoutTree");
    const elCounts = recalcs
      .map((e) => e.args?.elementCount ?? 0)
      .sort((a, b) => a - b);
    console.log(
      `\n== ${variant} (cpu ×${throttle}) — ${elements.page} elements, ${elements.sheet} in the sheet`,
    );
    console.log(
      `frames: ${gaps.length}, interval p50 ${pct(0.5)} ms · p90 ${pct(0.9)} · p99 ${pct(0.99)} · max ${pct(1)}; ${over} over 20 ms`,
    );
    for (const name of [
      "UpdateLayoutTree",
      "Layout",
      "PrePaint",
      "Paint",
      "Layerize",
      "FunctionCall",
      "EventDispatch",
    ]) {
      const s = sum(name);
      console.log(
        `  ${name.padEnd(17)} ${String(s.n).padStart(4)} × → ${s.ms.toFixed(1)} ms`,
      );
    }
    if (elCounts.length > 0)
      console.log(
        `  restyled elements per recalc: p50 ${elCounts[Math.floor(elCounts.length / 2)]} · max ${elCounts.at(-1)}`,
      );
    await page.close();
  }
});
