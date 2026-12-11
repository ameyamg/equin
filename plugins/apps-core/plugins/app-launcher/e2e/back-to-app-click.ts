// What one click on the launcher's "Back to <app>" costs (report-1796597581-e8nnxm):
// opens Sonata in the demo's Desktop (default /about/demo/at/desktop/sonata),
// takes its window full screen, hovers the launcher and clicks "Back to
// Desktop", and prints per round the click's Event Timing duration,
// the long-animation-frame split (script, forced style/layout inside the
// scripts, the frame's own style/layout) and how many checkVisibility calls
// ran inside the click's task and how long they took; then ("later") the
// forced style/layout scripts paid in the frames after the click's, by script.
//
// Usage:
//   ./equin run plugins/apps-core/plugins/app-launcher/e2e/back-to-app-click.ts \
//     [--path /about/demo/at/desktop/sonata] [--rounds 5] [--viewport 1440x900] \
//     [--windows 4] [--probe 1] [--trace 1]
// With --trace 1 and
// BTC_TRACE_CATEGORIES=devtools.timeline,disabled-by-default-devtools.timeline.stack
// it also prints each recalc a script forced, with the script's stack.

import {
  arg,
  numArg,
  pageUrl,
  withBrowser,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import { z } from "zod";
import { openLauncherGrid } from "./grid";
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
// --windows N: open N windows of the app before going full screen (Alt+N, the
// desktop's new window) — the fullscreen-switch budget run, which files most
// of the report's occurrences, clicks with 4.
const windows = numArg("windows", 1);
const stub = arg("stub", "") === "1";
// --probe 1: time every layout-reading DOM call after the click and print the
// ones that took ≥ 2 ms (a forced style/layout) with their stack.
const probe = arg("probe", "") === "1";
// --trace 1: a devtools trace of the 2 s after the click, summed: the time the
// renderer spent recalculating style and laying out, and how many elements it
// restyled — the switch's real style/layout cost, wherever a read forced it.
const trace = arg("trace", "") === "1";

const TraceEventSchema = z.object({
  name: z.string(),
  ph: z.string(),
  ts: z.number().optional(),
  tid: z.number().optional(),
  dur: z.number().optional(),
  args: z
    .object({
      elementCount: z.number().optional(),
      beginData: z
        .object({
          dirtyObjects: z.number().optional(),
          totalObjects: z.number().optional(),
          // Present on a recalc a script forced (with the
          // disabled-by-default-devtools.timeline.stack category).
          stackTrace: z
            .array(
              z.object({
                functionName: z.string(),
                url: z.string(),
                lineNumber: z.number(),
                columnNumber: z.number(),
              }),
            )
            .optional(),
        })
        .optional(),
    })
    .optional(),
});
type TraceEvent = z.infer<typeof TraceEventSchema>;
type TraceSum = {
  styleMs: number;
  layoutMs: number;
  restyled: number;
  layouts: string[];
};
const [vw, vh] = arg("viewport", "1440x900").split("x").map(Number);

const RoundSchema = z.object({
  eventMs: z.number(),
  frameMs: z.number(),
  scriptMs: z.number(),
  forcedMs: z.number(),
  frameStyleLayoutMs: z.number(),
  checkVisibilityCalls: z.number(),
  checkVisibilityMs: z.number(),
  laterForcedMs: z.number(),
  allFramesMs: z.number(),
  laterForced: z.array(z.string()),
  slowReads: z.array(z.string()),
  trace: z
    .object({
      styleMs: z.number(),
      layoutMs: z.number(),
      restyled: z.number(),
      layouts: z.array(z.string()),
    })
    .nullable(),
});
type Round = z.infer<typeof RoundSchema>;

const results: Round[] = await withBrowser(async (h) => {
  const { page } = await h.session({
    viewport: { width: vw ?? 1440, height: vh ?? 900 },
  });
  const out: Round[] = [];
  for (let i = 0; i < rounds; i++) {
    await page.goto(url, { waitUntil: "load" });
    const full = page.getByRole("button", { name: "Full screen" }).last();
    await full.waitFor({ timeout: 60_000 });
    await page.waitForTimeout(2000);
    for (let open = 1; open < windows; open++) {
      await page.locator("[data-floating-window-id]").first().click();
      await page.keyboard.press("Alt+n");
      await page
        .locator("[data-floating-window-id]")
        .nth(open)
        .waitFor({ timeout: 30_000 });
      await page.waitForTimeout(2000);
    }
    await full.click();
    await page.waitForTimeout(1000);
    const grid = await openLauncherGrid(page);
    const back = grid.getByRole("button", { name: /^Back to Desktop$/ });
    await back.waitFor({ timeout: 30_000 });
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
    await page.evaluate((probe) => {
      const w = window as unknown as Record<string, unknown>;
      w.__btcClickAt = performance.now();
      const slow: string[] = [];
      w.__btcSlow = slow;
      if (!probe) return;
      const time = <A extends unknown[], R>(
        name: string,
        fn: (this: unknown, ...a: A) => R,
      ) =>
        function (this: unknown, ...a: A): R {
          const t = performance.now();
          const r = fn.apply(this, a);
          const d = performance.now() - t;
          if (d >= 2)
            slow.push(
              `${d.toFixed(0)} ms ${name} ${(this as Element)?.tagName ?? ""}[${(this as Element)?.getAttribute?.("aria-label") ?? ""}].${String((this as Element)?.className ?? "").slice(0, 40)}\n${(new Error().stack ?? "").split("\n").slice(2, 14).join("\n")}`,
            );
          return r;
        };
      for (const m of [
        "getBoundingClientRect",
        "getClientRects",
        "checkVisibility",
      ] as const) {
        const proto = Element.prototype as unknown as Record<
          string,
          (...a: unknown[]) => unknown
        >;
        proto[m] = time(m, proto[m]!);
      }
      HTMLElement.prototype.focus = time("focus", HTMLElement.prototype.focus);
      HTMLElement.prototype.blur = time("blur", HTMLElement.prototype.blur);
      for (const m of ["getAnimations", "animate", "scrollIntoView"] as const) {
        const proto = Element.prototype as unknown as Record<
          string,
          (...a: unknown[]) => unknown
        >;
        proto[m] = time(m, proto[m]!);
      }
      Document.prototype.getAnimations = time(
        "document.getAnimations",
        Document.prototype.getAnimations,
      );
      for (const [proto, props] of [
        [
          HTMLElement.prototype,
          [
            "offsetWidth",
            "offsetHeight",
            "offsetTop",
            "offsetLeft",
            "offsetParent",
          ],
        ],
        [
          Element.prototype,
          [
            "clientWidth",
            "clientHeight",
            "scrollTop",
            "scrollLeft",
            "scrollWidth",
            "scrollHeight",
          ],
        ],
      ] as const)
        for (const prop of props) {
          const d = Object.getOwnPropertyDescriptor(proto, prop)!;
          Object.defineProperty(proto, prop, {
            ...d,
            get: time(prop, d.get!),
          });
        }
      const gcs = window.getComputedStyle;
      window.getComputedStyle = (el, pseudo) => {
        const cs = gcs(el, pseudo);
        return new Proxy(cs, {
          get(target, key) {
            const t = performance.now();
            const v = Reflect.get(target, key) as unknown;
            const d = performance.now() - t;
            if (d >= 2)
              slow.push(
                `${d.toFixed(0)} ms getComputedStyle.${String(key)} ${el.tagName}\n${(new Error().stack ?? "").split("\n").slice(2, 14).join("\n")}`,
              );
            return typeof v === "function"
              ? (v as (...a: unknown[]) => unknown).bind(target)
              : v;
          },
        });
      };
    }, probe);
    const cdp = trace ? await page.context().newCDPSession(page) : null;
    const events: TraceEvent[] = [];
    if (cdp) {
      cdp.on("Tracing.dataCollected", (e) => {
        for (const raw of e.value) events.push(TraceEventSchema.parse(raw));
      });
      await cdp.send("Tracing.start", {
        categories: process.env.BTC_TRACE_CATEGORIES ?? "devtools.timeline",
        transferMode: "ReportEvents",
      });
    }
    await back.click();
    await page.waitForTimeout(2000);
    let traced: TraceSum | null = null;
    if (cdp) {
      const done = new Promise<void>((resolve) =>
        cdp.once("Tracing.tracingComplete", () => resolve()),
      );
      await cdp.send("Tracing.end");
      await done;
      traced = { styleMs: 0, layoutMs: 0, restyled: 0, layouts: [] };
      const passes: TraceEvent[] = [];
      for (const e of events) {
        if (e.ph !== "X") continue;
        if (e.name === "UpdateLayoutTree") {
          traced.styleMs += (e.dur ?? 0) / 1000;
          traced.restyled += e.args?.elementCount ?? 0;
        } else if (e.name === "Layout") {
          traced.layoutMs += (e.dur ?? 0) / 1000;
          passes.push(e);
        }
      }
      // The biggest layout passes: how long, and how many objects of the
      // tree each one had dirty.
      // Inside the slowest pass: the events nested in it, by name.
      const slowest = [...passes].sort(
        (a, b) => (b.dur ?? 0) - (a.dur ?? 0),
      )[0];
      if (slowest && process.env.BTC_TRACE_CATEGORIES) {
        const inside = new Map<string, number>();
        for (const e of events)
          if (
            e !== slowest &&
            e.ph === "X" &&
            e.tid === slowest.tid &&
            e.ts! >= slowest.ts! &&
            e.ts! + (e.dur ?? 0) <= slowest.ts! + slowest.dur!
          )
            inside.set(e.name, (inside.get(e.name) ?? 0) + (e.dur ?? 0) / 1000);
        console.log(
          `slowest layout ${(slowest.dur! / 1000).toFixed(0)} ms holds: ` +
            [...inside]
              .sort((a, b) => b[1] - a[1])
              .slice(0, 15)
              .map(([n, ms]) => `${n} ${ms.toFixed(1)}`)
              .join(", "),
        );
      }
      // The recalcs a script forced (they carry its stack), biggest first.
      for (const e of events
        .filter(
          (e) =>
            e.ph === "X" &&
            (e.name === "UpdateLayoutTree" || e.name === "Layout") &&
            (e.dur ?? 0) >= 2000 &&
            e.args?.beginData?.stackTrace !== undefined,
        )
        .sort((a, b) => (b.dur ?? 0) - (a.dur ?? 0))
        .slice(0, 6))
        console.log(
          `forced ${e.name} ${((e.dur ?? 0) / 1000).toFixed(0)} ms (${e.args?.elementCount ?? "?"} elements):\n` +
            e
              .args!.beginData!.stackTrace!.slice(0, 10)
              .map(
                (f) =>
                  `    at ${f.functionName || "(anonymous)"} ${f.url.split("/").slice(-3).join("/")}:${f.lineNumber}:${f.columnNumber}`,
              )
              .join("\n"),
        );
      traced.layouts = passes
        .sort((a, b) => (b.dur ?? 0) - (a.dur ?? 0))
        .slice(0, 4)
        .map(
          (e) =>
            `${((e.dur ?? 0) / 1000).toFixed(0)} ms ${e.args?.beginData?.dirtyObjects}/${e.args?.beginData?.totalObjects} dirty`,
        );
      await cdp.detach();
    }
    const raw = await page.evaluate(() => {
      const rec = (window as unknown as Record<string, unknown>).__btc as {
        event: number;
        loafs: {
          duration: number;
          renderStart: number;
          styleAndLayoutStart: number;
          startTime: number;
          scripts: {
            duration: number;
            forcedStyleAndLayoutDuration: number;
            invoker: string;
            sourceFunctionName: string;
            sourceURL: string;
          }[];
        }[];
        cv: number;
        cvMs: number;
      };
      const worst = [...rec.loafs].sort((a, b) => b.duration - a.duration)[0];
      // The frames after the click's own (the slowest one): forced style /
      // layout a script paid there, by script.
      const clickAt = (window as unknown as Record<string, number>)
        .__btcClickAt!;
      const later = rec.loafs.filter(
        (l) => l !== worst && l.startTime >= clickAt,
      );
      const laterScripts = later
        .flatMap((l) => l.scripts)
        .filter((x) => x.forcedStyleAndLayoutDuration >= 5);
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
        slowReads: (window as unknown as Record<string, string[]>).__btcSlow!,
        // Every long frame from the click on, the click's included: what the
        // switch cost in all, wherever its layout was paid.
        allFramesMs: rec.loafs
          .filter((l) => l.startTime + l.duration >= clickAt)
          .reduce((s, l) => s + l.duration, 0),
        laterForcedMs: later.reduce(
          (s, l) =>
            s +
            l.scripts.reduce((t, x) => t + x.forcedStyleAndLayoutDuration, 0),
          0,
        ),
        laterForced: laterScripts.map(
          (x) =>
            `${x.forcedStyleAndLayoutDuration.toFixed(0)} ms ${x.invoker} ${x.sourceFunctionName} ${x.sourceURL.split("/").slice(-2).join("/")}`,
        ),
      };
    });
    out.push(RoundSchema.parse({ ...raw, trace: traced }));
  }
  return out;
});

const f = (n: number) => n.toFixed(0).padStart(6);
console.log(
  "round  event  frame script forced frameSL  cvCalls  cvMs  later allLoAF",
);
results.forEach((r, i) => {
  console.log(
    `${String(i + 1).padStart(5)} ${f(r.eventMs)} ${f(r.frameMs)} ${f(r.scriptMs)} ${f(r.forcedMs)} ${f(r.frameStyleLayoutMs)} ${String(r.checkVisibilityCalls).padStart(8)} ${f(r.checkVisibilityMs)} ${f(r.laterForcedMs)} ${f(r.allFramesMs)}`,
  );
  if (r.trace)
    console.log(
      `        trace: style ${r.trace.styleMs.toFixed(0)} ms (${r.trace.restyled} elements), layout ${r.trace.layoutMs.toFixed(0)} ms: ${r.trace.layouts.join(", ")}`,
    );
  for (const line of r.laterForced) console.log(`        later: ${line}`);
  for (const line of r.slowReads) console.log(`        slow read: ${line}`);
});
