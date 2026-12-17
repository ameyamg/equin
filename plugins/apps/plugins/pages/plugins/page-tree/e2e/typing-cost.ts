/**
 * What the scroll owner costs while typing in a long page: `pages/long-page-cost`
 * (a ~700-block page in memory, its scroller owned — the Pages pane's shape)
 * against `pages/long-page-cost-unowned` (the same page, unowned).
 *
 * Per run, in Chromium, parked mid-page by the wheel, the caret at the end of
 * a line: KEYS characters typed, then ENTERS × (Enter + a word). Read:
 *  - latency: each keydown to the first PAINTED frame (after-layout's
 *    painted-frame watch) showing its edit — the typed line one character
 *    longer, or one more block for an Enter;
 *  - the page's own time from CDP `Performance.getMetrics` (ScriptDuration,
 *    LayoutDuration, TaskDuration) over the whole typing.
 * Runs alternate owned / unowned RUNS times; medians and p95 are printed.
 * A measurement, not a test.
 *
 *   ./equin run plugins/apps/plugins/pages/plugins/page-tree/e2e/typing-cost.ts \
 *     [--runs 5] [--dpr 2] [--profile]
 *
 * `--profile` records the Enters with the CDP profiler and prints, per stage,
 * the functions with the most self time summed over the runs (where the
 * difference goes).
 */
import type { CDPSession, Page } from "playwright";
import {
  flag,
  boot,
  numArg,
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
  kind: "tool",
  target: "build",
  writes: false,
  run: {
    manual: ["timing"],
    why: "A cost measurement in a real browser: its numbers depend on the host's load, so it must not gate anything unattended.",
  },
} satisfies E2eScript;

const STAGES = {
  owned: "/debug/exhibit-stage/pages/long-page-cost",
  unowned: "/debug/exhibit-stage/pages/long-page-cost-unowned",
} as const;
type Stage = keyof typeof STAGES;
const VIEWPORT = { width: 900, height: 900 };
const SCROLLER = "[data-page-scroller]";
const RUNS = numArg("runs", 5);
const dpr = numArg("dpr", 2);
const KEYS = 40;
const ENTERS = 8;
const PARK = 15_000;
const PROFILE = flag("profile");
const METRICS = ["ScriptDuration", "LayoutDuration", "TaskDuration"] as const;

interface Run {
  chars: number[];
  enters: number[];
  metrics: Record<(typeof METRICS)[number], number>;
  /** Self ms by `function url:line`, over the Enters (with --profile). */
  self: Map<string, number>;
}

interface ProfileNode {
  id: number;
  callFrame: { functionName: string; url: string; lineNumber: number };
}

function selfTime(profile: {
  nodes: ProfileNode[];
  samples: number[];
  timeDeltas: number[];
}): Map<string, number> {
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const out = new Map<string, number>();
  profile.samples.forEach((id, i) => {
    const f = byId.get(id)!.callFrame;
    const file = f.url.split("/").slice(-2).join("/");
    const key = `${f.functionName || "(anonymous)"} ${file}:${f.lineNumber + 1}`;
    out.set(key, (out.get(key) ?? 0) + (profile.timeDeltas[i] ?? 0) / 1000);
  });
  return out;
}

async function metrics(cdp: CDPSession): Promise<Record<string, number>> {
  const { metrics: list } = await cdp.send("Performance.getMetrics");
  return Object.fromEntries(list.map((m) => [m.name, m.value]));
}

async function once(page: Page, stage: Stage): Promise<Run> {
  await boot(page, pathUrl(STAGES[stage]), {
    marker: `${SCROLLER} [data-block-text]`,
    timeoutMs: 60_000,
    settleMs: 1500,
  });
  const c = await page.evaluate((sel) => {
    const r = document.querySelector(sel)!.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, SCROLLER);
  await page.mouse.move(c.x, c.y);
  for (let left = PARK; left > 0; left -= 1000) {
    await page.mouse.wheel(0, 1000);
    await page.waitForTimeout(40);
  }
  await page.waitForTimeout(800);
  const at = await page.evaluate((sel) => {
    const sc = document.querySelector<HTMLElement>(sel)!;
    const top = sc.getBoundingClientRect().top;
    const line = [
      ...sc.querySelectorAll<HTMLElement>("[data-block-text]"),
    ].find(
      (l) =>
        l.getBoundingClientRect().top > top + 250 &&
        (l.textContent ?? "").length > 40,
    );
    if (!line) throw new Error("no line on screen");
    // The row, not its text root: waking the line swaps the root.
    line.closest("[data-block-id]")!.setAttribute("data-e2e-line", "");
    const first = line.getClientRects()[0]!;
    return {
      x: first.right - 4,
      y: first.top + first.height / 2,
      scrollTop: sc.scrollTop,
    };
  }, SCROLLER);
  if (at.scrollTop < PARK / 2)
    throw new Error(`${stage}: parked at ${at.scrollTop}, not mid-page`);
  await page.mouse.click(at.x, at.y);
  await page.keyboard.press("End");
  await page.waitForTimeout(500);
  // Every painted frame: when, the typed line's length, the block count.
  await page.evaluate((sel) => {
    const w = window as unknown as PaintedFramesWindow & {
      __frames: { at: number; len: number; blocks: number }[];
      __keys: number[];
      __stop: () => void;
    };
    const sc = document.querySelector<HTMLElement>(sel)!;
    const line = sc.querySelector<HTMLElement>("[data-e2e-line]")!;
    w.__frames = [];
    w.__keys = [];
    addEventListener(
      "keydown",
      () => {
        w.__keys.push(performance.now());
      },
      { capture: true },
    );
    w.__stop = w.__equinPaintedFrames.watch(
      () => ({
        at: performance.now(),
        len: (line.querySelector("[data-block-text]")?.textContent ?? "")
          .length,
        blocks: sc.querySelectorAll("[data-block-id]").length,
      }),
      (f) => {
        w.__frames.push(f);
      },
    );
  }, SCROLLER);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  const m0 = await metrics(cdp);
  for (let i = 0; i < KEYS; i++) {
    await page.keyboard.type("x");
    await page.waitForTimeout(60);
  }
  if (PROFILE) {
    await cdp.send("Profiler.enable");
    await cdp.send("Profiler.setSamplingInterval", { interval: 100 });
    await cdp.send("Profiler.start");
  }
  for (let i = 0; i < ENTERS; i++) {
    await page.keyboard.press("Enter");
    await page.waitForTimeout(150);
  }
  const self = PROFILE
    ? selfTime((await cdp.send("Profiler.stop")).profile as never)
    : new Map<string, number>();
  await page.waitForTimeout(600);
  const m1 = await metrics(cdp);
  await cdp.detach();
  const { frames, keys } = await page.evaluate(() => {
    const w = window as unknown as {
      __frames: { at: number; len: number; blocks: number }[];
      __keys: number[];
      __stop: () => void;
    };
    w.__stop();
    return { frames: w.__frames, keys: w.__keys };
  });
  const len0 = frames[0]!.len;
  const blocks0 = frames[0]!.blocks;
  const chars = keys.slice(0, KEYS).map((t, i) => {
    const f = frames.find((x) => x.at >= t && x.len >= len0 + i + 1);
    return f ? f.at - t : NaN;
  });
  const enters = keys.slice(KEYS, KEYS + ENTERS).map((t, i) => {
    const f = frames.find((x) => x.at >= t && x.blocks >= blocks0 + i + 1);
    return f ? f.at - t : NaN;
  });
  return {
    chars,
    enters,
    self,
    metrics: Object.fromEntries(
      METRICS.map((k) => [k, ((m1[k] ?? 0) - (m0[k] ?? 0)) * 1000]),
    ) as Run["metrics"],
  };
}

const fmt = (n: number) => (Math.round(n * 10) / 10).toString();
const quantile = (xs: number[], q: number) => {
  const s = xs.filter((x) => !Number.isNaN(x)).sort((a, b) => a - b);
  return s.length === 0
    ? NaN
    : s[Math.min(s.length - 1, Math.floor(q * s.length))]!;
};

const r = report("pages — typing cost, owned vs unowned");
const runs: Record<Stage, Run[]> = { owned: [], unowned: [] };

await withBrowser(async (h) => {
  for (let i = 0; i < RUNS; i++)
    for (const stage of ["owned", "unowned"] as const) {
      const { page } = await h.session({
        viewport: VIEWPORT,
        deviceScaleFactor: dpr,
      });
      await installPaintedFramesOnPage(page);
      runs[stage].push(await once(page, stage));
      await page.close();
    }
});

for (const stage of ["owned", "unowned"] as const) {
  const chars = runs[stage].flatMap((x) => x.chars);
  const enters = runs[stage].flatMap((x) => x.enters);
  const lost = [...chars, ...enters].filter(Number.isNaN).length;
  const med = (k: (typeof METRICS)[number]) =>
    quantile(
      runs[stage].map((x) => x.metrics[k]),
      0.5,
    );
  r.note(
    `${stage}: key → painted median ${fmt(quantile(chars, 0.5))} ms, p95 ${fmt(quantile(chars, 0.95))} ms; ` +
      `Enter → painted median ${fmt(quantile(enters, 0.5))} ms, p95 ${fmt(quantile(enters, 0.95))} ms; ` +
      `per run median script ${fmt(med("ScriptDuration"))} ms, layout ${fmt(med("LayoutDuration"))} ms, task ${fmt(med("TaskDuration"))} ms` +
      (lost ? `; ${lost} edits never seen painted` : ""),
  );
  if (PROFILE) {
    const sum = new Map<string, number>();
    for (const run of runs[stage])
      for (const [k, v] of run.self) sum.set(k, (sum.get(k) ?? 0) + v);
    const top = [...sum]
      .filter(([k]) => !k.startsWith("(idle)") && !k.startsWith("(program)"))
      .sort((a, b) => b[1] - a[1])
      .slice(0, 25);
    r.note(
      `${stage} self time over the Enters, ${RUNS} runs:\n` +
        top.map(([k, v]) => `  ${fmt(v).padStart(8)} ms  ${k}`).join("\n"),
    );
  }
  r.ok(`${stage}: ${RUNS} runs measured`, runs[stage].length === RUNS);
}

await r.finish();
