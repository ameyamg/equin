// What one click that opens an app in the desktop costs
// (report-1796753241-dkazgn: the window's "New tab"; report-1796753241-if44ko:
// a shelf app): loads the desktop at --path, clicks the button named --click
// (a regex), and prints per round the click's Event Timing duration, its
// long-animation-frame split (script, forced style/layout inside the scripts,
// the frame's own style/layout), when the app's first pane is on screen
// (content: -1 when none appeared), and the CPU profile's top self time by
// function over the click's frame.
//
// Usage:
//   ./equin run plugins/apps/plugins/desktop/plugins/windows/e2e/open-click-profile.ts \
//     [--composition website] [--path /demo/at/desktop] [--click "^Agent Manager$"] \
//     [--hover "[role=tablist]"] [--trace 1] [--rounds 5] [--top 12] [--viewport 1440x900]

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

const url = pageUrl(arg("path", "/demo/at/desktop"));
const click = new RegExp(arg("click", "^Agent Manager$"));
// --hover <css>: hover this element first (the window's New tab shows only
// while its titlebar is hovered: --hover '[role=tablist]').
const hover = arg("hover");
// --trace 1: list every style recalc / layout pass of the 1.5 s after the
// click (≥ 1 ms) with the script function that forced it, if one did.
const trace = arg("trace", "") === "1";
// --throttle N: CPU slowed N× (Emulation.setCPUThrottlingRate), to split a
// slow device's cost; measure before/after unthrottled.
const throttle = numArg("throttle", 1);
const rounds = numArg("rounds", 5);
const top = numArg("top", 12);
const [vw, vh] = arg("viewport", "1440x900").split("x").map(Number);

const RoundSchema = z.object({
  eventMs: z.number(),
  contentMs: z.number(),
  frameMs: z.number(),
  scriptMs: z.number(),
  forcedMs: z.number(),
  frameStyleLayoutMs: z.number(),
  forcedBy: z.array(z.string()),
});
type Round = z.infer<typeof RoundSchema> & {
  selfTop: string[];
  passes: string[];
};

const TraceEventSchema = z.object({
  name: z.string(),
  ph: z.string(),
  ts: z.number().optional(),
  dur: z.number().optional(),
  args: z
    .object({
      elementCount: z.number().optional(),
      data: z.object({ type: z.string().optional() }).optional(),
      beginData: z
        .object({
          dirtyObjects: z.number().optional(),
          totalObjects: z.number().optional(),
          stackTrace: z
            .array(
              z.object({
                functionName: z.string(),
                url: z.string().optional(),
                lineNumber: z.number().optional(),
                columnNumber: z.number().optional(),
              }),
            )
            .optional(),
        })
        .optional(),
    })
    .optional(),
});
type TraceEvent = z.infer<typeof TraceEventSchema>;

const ProfileSchema = z.object({
  nodes: z.array(
    z.object({
      id: z.number(),
      callFrame: z.object({
        functionName: z.string(),
        url: z.string(),
        lineNumber: z.number(),
        columnNumber: z.number(),
      }),
    }),
  ),
  samples: z.array(z.number()).optional(),
  timeDeltas: z.array(z.number()).optional(),
});

const results: Round[] = await withBrowser(async (h) => {
  const { page } = await h.session({
    viewport: { width: vw ?? 1440, height: vh ?? 900 },
  });
  const out: Round[] = [];
  for (let i = 0; i < rounds; i++) {
    await page.goto(url, { waitUntil: "load" });
    const target = page.getByRole("button", { name: click }).first();
    await target.waitFor({ timeout: 60_000 });
    await page.waitForTimeout(3000);
    await page.evaluate(() => {
      const w = window as unknown as Record<string, unknown>;
      const rec = { event: 0, start: 0, content: 0, loafs: [] as unknown[] };
      w.__ocp = rec;
      // When the opened app's first pane is on screen (the first task after
      // the frame a new [data-pane-id] box lands in), from the click's own
      // timestamp: the click's Event Timing duration ends at its first
      // paint, which may hold only the window's frame.
      const base = document.querySelectorAll("[data-pane-id]").length;
      const mo = new MutationObserver(() => {
        if (
          rec.content ||
          document.querySelectorAll("[data-pane-id]").length <= base
        )
          return;
        mo.disconnect();
        requestAnimationFrame(() =>
          setTimeout(() => {
            rec.content = performance.now();
          }, 0),
        );
      });
      mo.observe(document.body, { childList: true, subtree: true });
      addEventListener(
        "click",
        (ev) => {
          if (!rec.start) rec.start = ev.timeStamp;
        },
        { capture: true },
      );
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
    });
    const cdp = await page.context().newCDPSession(page);
    const events: TraceEvent[] = [];
    if (trace) {
      cdp.on("Tracing.dataCollected", (e) => {
        for (const raw of e.value) events.push(TraceEventSchema.parse(raw));
      });
      await cdp.send("Tracing.start", {
        categories:
          "devtools.timeline,disabled-by-default-devtools.timeline.stack",
        transferMode: "ReportEvents",
      });
    }
    if (throttle > 1)
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });
    await cdp.send("Profiler.enable");
    await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
    await cdp.send("Profiler.start");
    if (hover !== undefined) {
      await page.locator(hover).first().hover();
      await page.waitForTimeout(300);
    }
    await target.click();
    await page.waitForTimeout(1500 * Math.max(1, throttle / 2));
    const { profile } = (await cdp.send("Profiler.stop")) as {
      profile: unknown;
    };
    const passes: string[] = [];
    if (trace) {
      const done = new Promise<void>((resolve) =>
        cdp.once("Tracing.tracingComplete", () => resolve()),
      );
      await cdp.send("Tracing.end");
      await done;
      const t0 = Math.min(
        ...events.filter((e) => e.ph === "X").map((e) => e.ts ?? Infinity),
      );
      let style = 0;
      let layout = 0;
      // The click's dispatch, and what forced style / layout cost inside it
      // and in the 1.5 s after.
      const click = events.find(
        (e) =>
          e.ph === "X" &&
          e.name === "EventDispatch" &&
          e.args?.data?.type === "click",
      );
      const clickStart = click?.ts ?? Infinity;
      const clickEnd = clickStart + (click?.dur ?? 0);
      let forcedIn = 0;
      let forcedAfter = 0;
      for (const e of events) {
        if (
          e.ph === "X" &&
          e.name === "EventDispatch" &&
          (e.args?.data?.type === "click" || e.args?.data?.type === "pointerup")
        ) {
          passes.push(
            `@${(((e.ts ?? 0) - t0) / 1000).toFixed(0)}–${(((e.ts ?? 0) + (e.dur ?? 0) - t0) / 1000).toFixed(0)} ${e.args.data.type} dispatch`,
          );
          continue;
        }
        if (
          e.ph !== "X" ||
          (e.name !== "Layout" && e.name !== "UpdateLayoutTree")
        )
          continue;
        const ms = (e.dur ?? 0) / 1000;
        if (e.name === "Layout") layout += ms;
        else style += ms;
        if (e.args?.beginData?.stackTrace !== undefined) {
          const ts = e.ts ?? 0;
          if (ts >= clickStart && ts <= clickEnd) forcedIn += ms;
          else if (ts > clickEnd) forcedAfter += ms;
        }
        if (ms < 1) continue;
        const by = e.args?.beginData?.stackTrace
          ?.slice(0, 6)
          .map(
            (f) =>
              `${f.functionName || "(anon)"}@${(f.url ?? "").split("/").slice(-2, -1)[0] ?? ""}:${f.columnNumber ?? ""}`,
          )
          .join(" < ");
        const objs =
          e.name === "Layout"
            ? ` ${e.args?.beginData?.dirtyObjects}/${e.args?.beginData?.totalObjects} dirty`
            : ` ${e.args?.elementCount ?? "?"} el`;
        passes.push(
          `@${(((e.ts ?? 0) - t0) / 1000).toFixed(0)} ${e.name} ${ms.toFixed(1)} ms${objs}${by === undefined ? "" : ` forced by ${by || "(anon)"}`}`,
        );
      }
      passes.push(
        `total style ${style.toFixed(0)} ms, layout ${layout.toFixed(0)} ms; click ${((click?.dur ?? 0) / 1000).toFixed(0)} ms, forced in it ${forcedIn.toFixed(0)} ms, forced after it ${forcedAfter.toFixed(0)} ms`,
      );
    }
    await cdp.detach();
    const p = ProfileSchema.parse(profile);
    const byId = new Map(p.nodes.map((n) => [n.id, n]));
    const self = new Map<string, number>();
    const samples = p.samples ?? [];
    const deltas = p.timeDeltas ?? [];
    for (let s = 0; s < samples.length; s++) {
      const n = byId.get(samples[s]!);
      if (!n) continue;
      const cf = n.callFrame;
      if (cf.functionName === "(idle)" || cf.functionName === "(program)")
        continue;
      const key = `${cf.functionName || "(anon)"} ${cf.url.split("/").slice(-2).join("/")}:${cf.lineNumber + 1}`;
      self.set(key, (self.get(key) ?? 0) + (deltas[s] ?? 0) / 1000);
    }
    const byFile = new Map<string, number>();
    for (const [k, ms] of self) {
      const file = k.split(" ")[1]?.split(":")[0] ?? "?";
      byFile.set(file, (byFile.get(file) ?? 0) + ms);
    }
    const fileTop = [...byFile]
      .sort((a, b) => b[1] - a[1])
      .slice(0, top)
      .map(([k, ms]) => `${ms.toFixed(1).padStart(6)} ms ${k}`);
    const selfTop = [...self]
      .sort((a, b) => b[1] - a[1])
      .slice(0, top)
      .map(([k, ms]) => `${ms.toFixed(1).padStart(6)} ms ${k}`)
      .concat(fileTop.map((l) => `[file] ${l}`));
    const raw = await page.evaluate(() => {
      const rec = (window as unknown as Record<string, unknown>).__ocp as {
        event: number;
        start: number;
        content: number;
        loafs: {
          duration: number;
          startTime: number;
          styleAndLayoutStart: number;
          scripts: {
            duration: number;
            forcedStyleAndLayoutDuration: number;
            invoker: string;
            sourceFunctionName: string;
          }[];
        }[];
      };
      const worst = [...rec.loafs].sort((a, b) => b.duration - a.duration)[0];
      return {
        eventMs: rec.event,
        contentMs: rec.content && rec.start ? rec.content - rec.start : -1,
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
        forcedBy: worst
          ? worst.scripts
              .filter((x) => x.forcedStyleAndLayoutDuration >= 2)
              .map(
                (x) =>
                  `${x.forcedStyleAndLayoutDuration.toFixed(0)}/${x.duration.toFixed(0)} ms ${x.invoker} ${x.sourceFunctionName}`,
              )
          : [],
      };
    });
    out.push({ ...RoundSchema.parse(raw), selfTop, passes });
  }
  return out;
});

const f = (n: number) => n.toFixed(0).padStart(6);
console.log("round  event content  frame script forced frameSL");
results.forEach((r, i) => {
  console.log(
    `${String(i + 1).padStart(5)} ${f(r.eventMs)} ${f(r.contentMs).padStart(7)} ${f(r.frameMs)} ${f(r.scriptMs)} ${f(r.forcedMs)} ${f(r.frameStyleLayoutMs)}`,
  );
  for (const line of r.forcedBy) console.log(`        forced: ${line}`);
  for (const line of r.selfTop) console.log(`        self: ${line}`);
  for (const line of r.passes) console.log(`        pass: ${line}`);
});
const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;
console.log(
  `median: event ${med(results.map((r) => r.eventMs)).toFixed(0)} ms, content ${med(results.map((r) => r.contentMs)).toFixed(0)} ms, frame ${med(results.map((r) => r.frameMs)).toFixed(0)} ms, script ${med(results.map((r) => r.scriptMs)).toFixed(0)} ms, forced ${med(results.map((r) => r.forcedMs)).toFixed(0)} ms`,
);
