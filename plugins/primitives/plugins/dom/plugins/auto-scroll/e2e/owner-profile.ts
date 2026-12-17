/**
 * Where the scroll owner's cost goes: the companion of `owner-cost.ts`, which
 * says how much; this says where. In Chromium, over one phase:
 *
 *  - `--stage cost` (default): css/scroll's `scroll/owner-cost` (2000 drawn
 *    rows, the reader parked below 60 churning ones) — or `--unowned 1`, its
 *    unowned twin — while the rows churn for 5 s, or (`--wheel 1`) over 60
 *    wheel notches;
 *  - `--stage transcript`: `scroll/owner-cost-transcript` (a follower with
 *    1500 rows of history in one column, a step streamed every frame),
 *    5 s of following.
 *
 * Prints, per frame (per notch for the wheel): a CPU profile's time under
 * each script artifact (inclusive: its code and the native reads and work it
 * calls — chunks are content-hashed, so each is named by functions seen in
 * it), the top functions inclusive and self, and the page's ResizeObserver
 * traffic. `--trace 1` takes a trace instead: the renderer main thread's self
 * time per event (style, layout, `NotifyResizeObservers`, …) and how many
 * rendering updates ran. `--callers a,b` adds who calls those functions.
 * A diagnosis, not a test.
 *
 *   ./equin run plugins/primitives/plugins/dom/plugins/auto-scroll/e2e/owner-profile.ts \
 *     [--stage cost|transcript] [--unowned 1] [--wheel 1] [--trace 1] [--dpr 2] [--top 40]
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
    why: "A CPU profile in a real browser: a diagnosis, not a gate.",
  },
} satisfies E2eScript;

function strArg(name: string): string | null {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? null : (process.argv[i + 1] ?? null);
}

const dpr = numArg("dpr", 2);
const unowned = numArg("unowned", 0) === 1;
const wheel = numArg("wheel", 0) === 1;
const trace = numArg("trace", 0) === 1;
const TOP = numArg("top", 40);
const CALLERS = strArg("callers")?.split(",") ?? [];
const stage = strArg("stage") ?? "cost";
if (stage !== "cost" && stage !== "transcript")
  throw new Error(`--stage ${stage}: cost or transcript`);
if (stage === "transcript" && (unowned || wheel))
  throw new Error("--stage transcript has no unowned twin and no wheel phase");
const PHASE_MS = 5000;
const STAGE =
  stage === "transcript"
    ? {
        path: "/debug/exhibit-stage/scroll/owner-cost-transcript",
        marker: '[data-follower] [data-row-key="row-1499"]',
      }
    : {
        path: unowned
          ? "/debug/exhibit-stage/scroll/owner-cost-unowned"
          : "/debug/exhibit-stage/scroll/owner-cost",
        marker: '[data-cost-scroller] [data-cost-row="1999"]',
      };
const unit = wheel ? "notch" : "frame";

interface ProfileNode {
  id: number;
  callFrame: {
    functionName: string;
    url: string;
    lineNumber: number;
    columnNumber: number;
  };
  children?: number[];
}
interface Profile {
  nodes: ProfileNode[];
  samples: number[];
  timeDeltas: number[];
}
interface TraceEvent {
  name: string;
  ph: string;
  ts: number;
  dur?: number;
  pid: number;
  tid: number;
  args?: { name?: string; data?: { functionName?: string } };
}
type Counts = Record<"observe" | "unobserve" | "callbacks" | "entries", number>;
interface PageProbe {
  __roCounts: Counts;
  __frames: number;
  __ownerCostChurn?: boolean;
}

const r = report("auto-scroll — where the scroll owner's cost goes");

/** Counts the page's frames and ResizeObserver traffic (every observer's). */
function probe(): void {
  const w = window as unknown as PageProbe;
  const counts: Counts = { observe: 0, unobserve: 0, callbacks: 0, entries: 0 };
  w.__roCounts = counts;
  w.__frames = 0;
  const tick = () => {
    w.__frames++;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  const Native = window.ResizeObserver;
  const { observe, unobserve } = Native.prototype;
  Native.prototype.observe = function (this: ResizeObserver, ...a) {
    counts.observe++;
    return observe.apply(this, a);
  };
  Native.prototype.unobserve = function (this: ResizeObserver, ...a) {
    counts.unobserve++;
    return unobserve.apply(this, a);
  };
  window.ResizeObserver = class extends Native {
    constructor(cb: ResizeObserverCallback) {
      super((entries, o) => {
        counts.callbacks++;
        counts.entries += entries.length;
        cb(entries, o);
      });
    }
  };
}

const read = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as PageProbe;
    return { frames: w.__frames, ro: { ...w.__roCounts } };
  });

async function park(page: Page): Promise<void> {
  const box = await page.evaluate(() => {
    const b = document
      .querySelector("[data-cost-scroller]")!
      .getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  });
  await page.mouse.move(box.x, box.y);
  for (let i = 0; i < 400; i++) {
    const below = await page.evaluate(() => {
      const sc = document.querySelector("[data-cost-scroller]")!;
      const row = sc.querySelector('[data-cost-row="59"]')!;
      return (
        row.getBoundingClientRect().bottom - sc.getBoundingClientRect().top
      );
    });
    if (below < -600) return;
    await page.mouse.wheel(0, 100);
    await page.waitForTimeout(16);
  }
  throw new Error("the wheel never parked below row 59");
}

/** The artifact a script URL is: a content-hashed chunk, or a vendor file. */
function artifactOf(url: string): string | null {
  if (!url) return null;
  const chunk = /\/artifacts\/(chunk\.[0-9a-f]+)\//.exec(url);
  if (chunk) return chunk[1]!;
  return url.split("/").pop()?.split("?")[0] ?? null;
}

function name(n: ProfileNode): string {
  const f = n.callFrame;
  const file = f.url.split("/").pop()?.split("?")[0] ?? "";
  return `${f.functionName || "(anon)"} ${file}:${f.lineNumber + 1}`;
}

function summarizeProfile(profile: Profile, units: number): void {
  const per = (ms: number) => (ms / Math.max(1, units)).toFixed(3);
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const parent = new Map<number, number>();
  for (const n of profile.nodes)
    for (const c of n.children ?? []) parent.set(c, n.id);
  const self = new Map<string, number>();
  const incl = new Map<string, number>();
  const under = new Map<string, number>();
  const callers = new Map<string, Map<string, number>>();
  let total = 0;
  for (let i = 0; i < profile.samples.length; i++) {
    const dt = (profile.timeDeltas[i + 1] ?? 0) / 1000;
    const leaf = byId.get(profile.samples[i]!)!;
    if (leaf.callFrame.functionName === "(idle)") continue;
    total += dt;
    const leafName = name(leaf);
    self.set(leafName, (self.get(leafName) ?? 0) + dt);
    const names = new Set<string>();
    const artifacts = new Set<string>();
    for (
      let id: number | undefined = leaf.id;
      id !== undefined;
      id = parent.get(id)
    ) {
      const node = byId.get(id)!;
      names.add(name(node));
      const a = artifactOf(node.callFrame.url);
      if (a !== null) artifacts.add(a);
    }
    for (const n of names) incl.set(n, (incl.get(n) ?? 0) + dt);
    for (const a of artifacts) under.set(a, (under.get(a) ?? 0) + dt);
    if (CALLERS.includes(leaf.callFrame.functionName)) {
      const chain: string[] = [];
      for (
        let id = parent.get(leaf.id);
        id !== undefined && chain.length < 4;
        id = parent.get(id)
      )
        chain.push(name(byId.get(id)!));
      const by =
        callers.get(leaf.callFrame.functionName) ?? new Map<string, number>();
      callers.set(leaf.callFrame.functionName, by);
      const k = chain.join(" < ");
      by.set(k, (by.get(k) ?? 0) + dt);
    }
  }
  const fnsOf = new Map<string, Set<string>>();
  for (const n of profile.nodes) {
    const a = artifactOf(n.callFrame.url);
    if (a === null || !n.callFrame.functionName) continue;
    const set = fnsOf.get(a) ?? new Set<string>();
    fnsOf.set(a, set);
    set.add(n.callFrame.functionName);
  }
  const top = <K>(m: Map<K, number>, n: number) =>
    [...m].sort((a, b) => b[1] - a[1]).slice(0, n);
  console.log(`busy ${per(total)} ms per ${unit}`);
  console.log(`\nunder each artifact (inclusive), ms per ${unit}:`);
  for (const [k, v] of top(under, 15))
    console.log(
      `  ${per(v).padStart(7)}  ${k}  [${[...(fnsOf.get(k) ?? [])].slice(0, 6).join(", ")}]`,
    );
  console.log(`\ninclusive, ms per ${unit}:`);
  for (const [k, v] of top(incl, TOP))
    console.log(`  ${per(v).padStart(7)}  ${k}`);
  console.log(`\nself, ms per ${unit}:`);
  for (const [k, v] of top(self, TOP))
    console.log(`  ${per(v).padStart(7)}  ${k}`);
  for (const [fn, by] of callers) {
    console.log(`\ncallers of ${fn}, ms per ${unit}:`);
    for (const [k, v] of top(by, 12))
      console.log(`  ${per(v).padStart(7)}  ${k}`);
  }
}

/** Self time per event name on the renderer main thread (nested events subtracted). */
function summarizeTrace(t: { traceEvents: TraceEvent[] }, units: number): void {
  const main = t.traceEvents.find(
    (e) => e.name === "thread_name" && e.args?.name === "CrRendererMain",
  );
  if (!main) throw new Error("no renderer main thread in the trace");
  const evs = t.traceEvents
    .filter(
      (e) =>
        e.pid === main.pid &&
        e.tid === main.tid &&
        e.ph === "X" &&
        e.dur !== undefined,
    )
    .sort((a, b) => a.ts - b.ts || b.dur! - a.dur!);
  const self = new Map<string, number>();
  /** Layout's self time by the script call it ran inside (forced), or none. */
  const layoutIn = new Map<string, number>();
  const stack: { end: number; name: string; child: number; dur: number }[] = [];
  const pop = (until: number) => {
    while (stack.length && stack[stack.length - 1]!.end <= until) {
      const s = stack.pop()!;
      const ms = (s.dur - s.child) / 1000;
      self.set(s.name, (self.get(s.name) ?? 0) + ms);
      if (s.name === "LocalFrameView::performLayout") {
        const call = [...stack]
          .reverse()
          .find((f) => f.name.startsWith("FunctionCall"));
        const k = call?.name ?? "(rendering step)";
        layoutIn.set(k, (layoutIn.get(k) ?? 0) + ms);
      }
    }
  };
  for (const e of evs) {
    pop(e.ts);
    const top = stack[stack.length - 1];
    if (top) top.child += e.dur!;
    const fn = e.args?.data?.functionName;
    stack.push({
      end: e.ts + e.dur!,
      name: e.name === "FunctionCall" && fn ? `FunctionCall ${fn}` : e.name,
      child: 0,
      dur: e.dur!,
    });
  }
  pop(Infinity);
  let total = 0;
  for (const v of self.values()) total += v;
  const updates = evs.filter(
    (e) => e.name === "LocalFrameView::NotifyResizeObservers",
  ).length;
  console.log(
    `\ntrace: ${updates} rendering updates over ${units} ${unit}s; main thread busy ${(total / units).toFixed(3)} ms per ${unit}; self ms per ${unit}:`,
  );
  for (const [k, v] of [...self].sort((a, b) => b[1] - a[1]).slice(0, TOP))
    console.log(`  ${(v / units).toFixed(3).padStart(7)}  ${k}`);
  console.log(
    `\nlayout by where it ran (forced inside a script call, or the rendering step), ms per ${unit}:`,
  );
  for (const [k, v] of [...layoutIn].sort((a, b) => b[1] - a[1]).slice(0, 8))
    console.log(`  ${(v / units).toFixed(3).padStart(7)}  ${k}`);
}

await withBrowser(async (h) => {
  const { page } = await h.session({
    viewport: { width: 900, height: 900 },
    deviceScaleFactor: dpr,
  });
  await page.addInitScript(probe);
  await boot(page, pathUrl(STAGE.path), {
    marker: STAGE.marker,
    timeoutMs: 60_000,
    settleMs: 1000,
  });
  if (stage === "cost") await park(page);
  await page.waitForTimeout(1500);
  const cdp = await page.context().newCDPSession(page);
  const browser = page.context().browser()!;
  if (trace)
    await browser.startTracing(page, {
      categories: [
        "devtools.timeline",
        "disabled-by-default-devtools.timeline",
        "blink",
      ],
    });
  else {
    await cdp.send("Profiler.enable");
    await cdp.send("Profiler.setSamplingInterval", { interval: 50 });
    await cdp.send("Profiler.start");
  }
  const before = await read(page);
  if (wheel) {
    for (let i = 0; i < 60; i++) {
      await page.mouse.wheel(0, 100);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(1500);
  } else if (stage === "cost") {
    await page.evaluate(() => {
      (window as unknown as PageProbe).__ownerCostChurn = true;
    });
    await page.waitForTimeout(PHASE_MS);
    await page.evaluate(() => {
      (window as unknown as PageProbe).__ownerCostChurn = false;
    });
  } else await page.waitForTimeout(PHASE_MS);
  const after = await read(page);
  const units = wheel ? 60 : after.frames - before.frames;
  console.log(
    `${stage}${stage === "cost" ? (unowned ? " unowned" : " owned") : ""} ${wheel ? "wheel" : "phase"}: ${units} ${unit}s @${dpr}x`,
  );
  console.log(
    `ResizeObserver per ${unit}: ${(Object.keys(after.ro) as (keyof Counts)[])
      .map(
        (k) =>
          `${k} ${((after.ro[k] - before.ro[k]) / Math.max(1, units)).toFixed(1)}`,
      )
      .join(", ")}`,
  );
  if (trace) {
    const traced = await browser.stopTracing();
    summarizeTrace(
      JSON.parse(traced.toString()) as { traceEvents: TraceEvent[] },
      units,
    );
  } else {
    const { profile } = (await cdp.send("Profiler.stop")) as {
      profile: Profile;
    };
    summarizeProfile(profile, units);
  }
  await cdp.detach();
  r.ok("measured", units > 0);
});
await r.finish();
