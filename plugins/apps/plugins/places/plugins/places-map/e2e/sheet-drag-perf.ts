// What a finger dragging the Places phone sheet costs per frame: drags the
// list sheet's grabber up and down with synthesized touches (CDP, one move per
// 16 ms) under a 4× CPU throttle, records a Chrome trace, and prints per
// run the frame intervals (rAF, and the same loop for 2 s at rest before the
// drag) and the main thread's style / layout / paint work during the drag —
// UpdateLayoutTree's element count included. Read-only.
//
// Read the drag's intervals against the at-rest ones: `./equin run` gives the
// browser background priority, and on a loaded host the headless page draws
// at 30 fps or less with nothing moving, so an interval alone is the host's.
// The main thread's work (and --detail) is the app's cost.
//
// Usage:
//   ./equin run plugins/apps/plugins/places/plugins/places-map/e2e/sheet-drag-perf.ts \
//     [--runs 1] [--throttle 4] [--out "$EQUIN_SCRATCH/drag"]
//     [--detail]
//
// --detail also explains the cost: a sampled JS profile of the drag (the
// functions with the most self time, and the most inclusive time among the
// page's own modules), and for every recalc of more than 500 elements what
// invalidated it (Chrome's invalidation tracking: the node, the reason, the
// selectors) and the script stack that scheduled it.

import { writeFileSync } from "node:fs";
import {
  arg,
  numArg,
  pathUrl,
  withBrowser,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";
import {
  formatProfilerReport,
  RENDER_PROFILER_GLOBAL,
  type ProfilerReport,
  type RenderProfilerWindow,
} from "@plugins/debug/plugins/render-profiler/core";

export const e2e = {
  kind: "tool",
  target: "build",
  writes: false,
  run: {
    manual: ["accounts", "timing"],
    why: "Needs the user's own places and the Google Maps key; frame times depend on host load.",
  },
} satisfies E2eScript;

const runs = numArg("runs", 1);
const throttle = numArg("throttle", 4);
const out = arg("out", "/tmp/sheet-drag");
const detail = process.argv.includes("--detail");

interface Ev {
  name: string;
  ph: string;
  ts: number;
  dur?: number;
  tdur?: number;
  pid: number;
  tid: number;
  args?: {
    name?: string;
    elementCount?: number;
    beginData?: { stackTrace?: Frame[] };
    data?: {
      nodeName?: string;
      reason?: string;
      extraData?: string;
      selectors?: { selector?: string }[];
      invalidationList?: {
        classes?: string[];
        attribute?: string;
        id?: string;
      }[];
      stackTrace?: Frame[];
    };
  };
}

interface Frame {
  functionName: string;
  url: string;
  lineNumber: number;
}

interface ProfileNode {
  id: number;
  callFrame: Frame;
  children?: number[];
}

await withBrowser(async (h) => {
  for (let run = 1; run <= runs; run++) {
    const variant = `run${run}`;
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
    if (detail) {
      await cdp.send("Profiler.enable");
      await cdp.send("Profiler.setSamplingInterval", { interval: 250 });
      await cdp.send("Profiler.start");
    }
    await cdp.send("Tracing.start", {
      categories: [
        "devtools.timeline",
        "disabled-by-default-devtools.timeline",
        "blink.user_timing",
        "benchmark",
        ...(detail
          ? [
              "disabled-by-default-devtools.timeline.invalidationTracking",
              "disabled-by-default-devtools.timeline.stack",
            ]
          : []),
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
    // The same rAF loop with no finger on the sheet: the frame rate this host
    // gives at rest, the floor a drag's intervals are read against.
    await page.waitForTimeout(2000);
    const rest = await page.evaluate(() => {
      const w = window as unknown as { __frames: number[] };
      const f = w.__frames.splice(0);
      return f.slice(1).map((t, i) => t - f[i]!);
    });
    rest.sort((a, b) => a - b);
    const restP50 = rest[Math.floor((rest.length - 1) / 2)] ?? NaN;
    const mark = (name: string) =>
      page.evaluate((n) => performance.mark(n), name);
    // Annotated: the imported const widens to string through page.evaluate.
    const PROFILER: typeof RENDER_PROFILER_GLOBAL = RENDER_PROFILER_GLOBAL;
    if (detail)
      await page.evaluate(
        (g: typeof RENDER_PROFILER_GLOBAL) =>
          (window as RenderProfilerWindow)[g]?.start({
            maxDurationMs: 120_000,
          }),
        PROFILER,
      );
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
    const renders: ProfilerReport | null = detail
      ? await page.evaluate((g: typeof RENDER_PROFILER_GLOBAL) => {
          const api = (window as RenderProfilerWindow)[g];
          if (!api) throw new Error(`window.${g} is not installed`);
          api.stop();
          return api.getReport();
        }, PROFILER)
      : null;
    const frames = await page.evaluate(() => {
      const w = window as unknown as { __frames: number[]; __stop: boolean };
      w.__stop = true;
      return w.__frames;
    });
    const profile = detail
      ? (
          (await cdp.send("Profiler.stop")) as unknown as {
            profile: {
              nodes: ProfileNode[];
              samples: number[];
              timeDeltas: number[];
            };
          }
        ).profile
      : null;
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
      `at rest: ${rest.length} frames in 2 s, interval p50 ${restP50.toFixed(1)} ms`,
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
    if (profile !== null) {
      writeFileSync(`${out}-${variant}.cpuprofile`, JSON.stringify(profile));
      printProfile(profile);
    }
    if (detail) printBigRecalcs(events, recalcs);
    if (renders !== null)
      console.log(formatProfilerReport(renders, { top: 15, commits: true }));
    await page.close();
  }
});

function where(f: Frame): string {
  const file = f.url.replace(/^.*\/(?=[^/]+\/[^/]+$)/, "");
  return `${f.functionName || "(anonymous)"} ${file}:${f.lineNumber + 1}`;
}

/** The drag's JS profile: top self time, and top inclusive time of named app frames. */
function printProfile(profile: {
  nodes: ProfileNode[];
  samples: number[];
  timeDeltas: number[];
}): void {
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const parent = new Map<number, number>();
  for (const n of profile.nodes)
    for (const c of n.children ?? []) parent.set(c, n.id);
  const self = new Map<string, number>();
  const total = new Map<string, number>();
  profile.samples.forEach((id, i) => {
    const dt = (profile.timeDeltas[i + 1] ?? 0) / 1000;
    const leaf = byId.get(id)!;
    const k = where(leaf.callFrame);
    self.set(k, (self.get(k) ?? 0) + dt);
    const seen = new Set<string>();
    for (let n: number | undefined = id; n !== undefined; n = parent.get(n)) {
      const f = byId.get(n)!.callFrame;
      if (f.url === "") continue;
      const key = where(f);
      if (seen.has(key)) continue;
      seen.add(key);
      total.set(key, (total.get(key) ?? 0) + dt);
    }
  });
  const top = (m: Map<string, number>, n: number) =>
    [...m].sort((a, b) => b[1] - a[1]).slice(0, n);
  console.log("  JS self time (ms):");
  for (const [k, ms] of top(self, 20))
    console.log(`    ${ms.toFixed(1).padStart(7)}  ${k}`);
  console.log("  JS inclusive time (ms, frames with a url):");
  for (const [k, ms] of top(total, 40))
    console.log(`    ${ms.toFixed(1).padStart(7)}  ${k}`);
}

/** For each big recalc: what invalidated it, and who scheduled it. */
function printBigRecalcs(events: Ev[], recalcs: Ev[]): void {
  const t0 = events.find((e) => e.name === "drag-start")?.ts ?? 0;
  const inval = events.filter((e) => e.name.includes("InvalidationTracking"));
  const sched = events.filter(
    (e) =>
      e.name === "ScheduleStyleRecalculation" ||
      e.name === "ScheduleStyleInvalidationTracking",
  );
  let prev = 0;
  for (const r of recalcs) {
    const n = r.args?.elementCount ?? 0;
    const from = prev;
    prev = r.ts + (r.dur ?? 0);
    if (n < 500) continue;
    console.log(
      `  recalc ${n} elements, ${((r.dur ?? 0) / 1000).toFixed(1)} ms at +${((r.ts - t0) / 1000).toFixed(0)} ms`,
    );
    const reasons = new Map<string, number>();
    for (const e of inval) {
      if (e.ts < from || e.ts > r.ts) continue;
      const d = e.args?.data;
      const sel = (d?.selectors ?? []).map((s) => s.selector).join(" | ");
      const list = (d?.invalidationList ?? [])
        .map((x) => x.attribute ?? x.id ?? x.classes?.join("."))
        .join(",");
      const k = `${e.name.replace("InvalidationTracking", "")} ${d?.nodeName ?? ""} ${d?.reason ?? ""} ${d?.extraData ?? ""} ${sel} ${list}`;
      reasons.set(k, (reasons.get(k) ?? 0) + 1);
    }
    for (const [k, c] of [...reasons].sort((a, b) => b[1] - a[1]).slice(0, 12))
      console.log(`    ${String(c).padStart(5)} × ${k.slice(0, 220)}`);
    const stacks = new Set<string>();
    for (const e of [...sched, ...inval]) {
      if (e.ts < from || e.ts > r.ts) continue;
      const st = e.args?.data?.stackTrace ?? e.args?.beginData?.stackTrace;
      if (st && st.length > 0)
        stacks.add(st.slice(0, 6).map(where).join(" < "));
    }
    for (const st of [...stacks].slice(0, 6)) console.log(`      by ${st}`);
  }
}
