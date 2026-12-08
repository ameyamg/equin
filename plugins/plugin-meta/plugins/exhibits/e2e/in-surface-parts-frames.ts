// The long frames of opening `exhibits/in-surface-parts` (eight grouped
// DataViews of the exhibits catalog, ~160 groups): per round, how long the
// page took to show its last stage's rows, its longest animation frame, the
// total of its long frames, how many ResizeObserver callbacks ran in them and
// how many ResizeObservers the page made, how many observe() calls they took,
// how many observations are live at the end and which elements were observed
// most often. `--profile` adds a CPU profile of the load, reporting the time
// spent in after-layout's snapshot (snapshotObservations, boxOf, depthOf).
//
// Opened by report-1796767780-27ovyy: one `useElementSize` observer per hook
// had the browser run ~357 callbacks in one rendering step, each paying an
// after-layout snapshot of every observation — 18–24 s frames.
//
//   ./equin run plugins/plugin-meta/plugins/exhibits/e2e/in-surface-parts-frames.ts [--rounds 3] [--throttle 4] [--profile]
//     [--page /agents --ready '[data-row-key]']   (another page, ready once `ready` shows)
import {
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
    why: "prints frame timings of one page load to compare builds; asserts no budget",
  },
} satisfies E2eScript;

function flag(name: string, fallback: number): number {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? fallback : Number(process.argv[at + 1]);
}

const rounds = flag("rounds", 3);
const throttle = flag("throttle", 1);
const profile = process.argv.includes("--profile");

function option(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? fallback : process.argv[at + 1]!;
}

const pagePath = option(
  "page",
  "/debug/exhibit-stage/exhibits/in-surface-parts;width=640",
);
const ready = option("ready", '[data-stage="table-edge"] [data-row-key]');

/** Functions whose CPU time `--profile` reports: total (self + callees). */
const PROFILED = ["snapshotObservations", "settle", "boxOf", "depthOf"];

interface ProfileNode {
  id: number;
  callFrame: { functionName: string };
  children?: number[];
}

/** Each named function's total time (self + callees, not double-counting a
 * recursive call), in ms, from a CDP CPU profile. */
function totalTimes(p: {
  nodes: ProfileNode[];
  samples?: number[];
  timeDeltas?: number[];
}): Record<string, number> {
  const parent = new Map<number, number>();
  for (const n of p.nodes)
    for (const c of n.children ?? []) parent.set(c, n.id);
  const byId = new Map(p.nodes.map((n) => [n.id, n]));
  const out: Record<string, number> = Object.fromEntries(
    PROFILED.map((n) => [n, 0]),
  );
  const deltas = p.timeDeltas ?? [];
  (p.samples ?? []).forEach((id, i) => {
    const dt = (deltas[i + 1] ?? 0) / 1000;
    const seen = new Set<string>();
    for (
      let at: number | undefined = id;
      at !== undefined;
      at = parent.get(at)
    ) {
      const name = byId.get(at)!.callFrame.functionName;
      if (name in out && !seen.has(name)) {
        seen.add(name);
        out[name]! += dt;
      }
    }
  });
  for (const k of Object.keys(out)) out[k] = Math.round(out[k]!);
  return out;
}

/** The functions with the most self time, in ms, from a CDP CPU profile. */
function topSelf(
  p: {
    nodes: (ProfileNode & {
      callFrame: { url: string; lineNumber: number };
    })[];
    samples?: number[];
    timeDeltas?: number[];
  },
  n: number,
): string[] {
  const byId = new Map(p.nodes.map((node) => [node.id, node]));
  const self = new Map<string, number>();
  const deltas = p.timeDeltas ?? [];
  (p.samples ?? []).forEach((id, i) => {
    const f = byId.get(id)!.callFrame;
    const file = f.url.split("/").pop() ?? "";
    const key = `${f.functionName || "(anon)"} ${file}:${f.lineNumber + 1}`;
    self.set(key, (self.get(key) ?? 0) + (deltas[i + 1] ?? 0) / 1000);
  });
  return [...self]
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([k, ms]) => `${Math.round(ms)} ${k}`);
}

interface Frame {
  ms: number;
  resizeCallbacks: number;
}

interface Probe {
  __frames: Frame[];
  __observers: number;
  __observes: number;
  __observed: Map<Element, number>;
  __live: Map<ResizeObserver, Set<Element>>;
}

await withBrowser(async (h) => {
  const r = report("in-surface-parts frames");
  for (let round = 0; round < rounds; round++) {
    const { page } = await h.session({
      viewport: { width: 760, height: 1400 },
      colorScheme: "dark",
    });
    await page.addInitScript(() => {
      const w = window as unknown as Probe;
      w.__frames = [];
      w.__observers = 0;
      w.__observes = 0;
      w.__observed = new Map();
      w.__live = new Map();
      const Native = window.ResizeObserver;
      const proto = Native.prototype;
      const observe = proto.observe;
      const unobserve = proto.unobserve;
      const disconnect = proto.disconnect;
      proto.observe = function (el, options) {
        w.__observes++;
        w.__observed.set(el, (w.__observed.get(el) ?? 0) + 1);
        let set = w.__live.get(this);
        if (set === undefined) w.__live.set(this, (set = new Set()));
        set.add(el);
        return observe.call(this, el, options);
      };
      proto.unobserve = function (el) {
        w.__live.get(this)?.delete(el);
        return unobserve.call(this, el);
      };
      proto.disconnect = function () {
        w.__live.delete(this);
        return disconnect.call(this);
      };
      window.ResizeObserver = class extends Native {
        constructor(cb: ResizeObserverCallback) {
          super(cb);
          w.__observers++;
        }
      };
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as unknown as {
          duration: number;
          scripts: { invoker: string }[];
        }[])
          w.__frames.push({
            ms: Math.round(entry.duration),
            resizeCallbacks: entry.scripts.filter(
              (s) => s.invoker === "ResizeObserverCallback",
            ).length,
          });
      }).observe({ type: "long-animation-frame", buffered: true });
    });
    if (throttle > 1) {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });
    }
    const cdp = profile ? await page.context().newCDPSession(page) : null;
    if (cdp !== null) {
      await cdp.send("Profiler.enable");
      await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
      await cdp.send("Profiler.start");
    }
    const t0 = Date.now();
    await page.goto(pathUrl(pagePath));
    await page.locator(ready).first().waitFor({ timeout: 120_000 });
    const readyMs = Date.now() - t0;
    await page.waitForTimeout(3000);
    const cpu = cdp === null ? null : (await cdp.send("Profiler.stop")).profile;
    const cpuMs = cpu === null ? undefined : totalTimes(cpu);
    const topSelfMs = cpu === null ? undefined : topSelf(cpu, 15);
    const stats = await page.evaluate(() => {
      const w = window as unknown as Probe;
      const frames = w.__frames;
      return {
        longestMs: Math.max(0, ...frames.map((f) => f.ms)),
        longFramesMs: frames.reduce((a, f) => a + f.ms, 0),
        resizeCallbacks: frames.reduce((a, f) => a + f.resizeCallbacks, 0),
        observersMade: w.__observers,
        observeCalls: w.__observes,
        liveObservations: [...w.__live.values()].reduce(
          (a, s) => a + [...s].filter((el) => el.isConnected).length,
          0,
        ),
        mostObserved: [...w.__observed]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 4)
          .map(([el, n]) => {
            const slot = el.getAttribute("data-slot");
            const cls = el.classList[0];
            const tag =
              el.tagName.toLowerCase() +
              (slot !== null ? `[${slot}]` : cls ? `.${cls}` : "");
            return `${tag} ×${n}`;
          }),
      };
    });
    console.log(
      JSON.stringify({ round, throttle, readyMs, ...stats, cpuMs, topSelfMs }),
    );
    await page.close();
  }
  r.ok("measured every round", true);
});
