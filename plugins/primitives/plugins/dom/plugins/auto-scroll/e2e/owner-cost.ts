/**
 * What the scroll owner costs on a heavy scroller: css/scroll's
 * `scroll/owner-cost` (owned) against `scroll/owner-cost-unowned` — one
 * `<Scroll>` of 2000 drawn rows, the first 60 changing their child list and
 * height on every animation frame on demand.
 *
 * Per run, in Chromium, the page's own time from CDP `Performance.getMetrics`
 * (ScriptDuration, LayoutDuration, RecalcStyleDuration, TaskDuration) over:
 *  - mount:  boot until the rows show (the owner's attach included);
 *  - churn:  CHURN_MS of the 60 rows ABOVE the reader growing and
 *            shrinking together every frame (the reader parked by the wheel
 *            below them, checked: unowned, the browser's anchoring keeps the
 *            rows on screen; owned, the owner's reconcile does);
 *  - wheel:  WHEEL_STEPS wheel notches down, LAND_MS to land.
 * Runs alternate owned / unowned RUNS times each; the medians are printed.
 * A measurement, not a test: it asserts nothing but that both ran.
 *
 *   ./equin run plugins/primitives/plugins/dom/plugins/auto-scroll/e2e/owner-cost.ts \
 *     [--runs 3] [--dpr 2]
 */
import type { CDPSession, Page } from "playwright";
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
    why: "A cost measurement in a real browser: its numbers depend on the host's load, so it must not gate anything unattended.",
  },
} satisfies E2eScript;

const STAGES = {
  owned: "/debug/exhibit-stage/scroll/owner-cost",
  unowned: "/debug/exhibit-stage/scroll/owner-cost-unowned",
} as const;
type Stage = keyof typeof STAGES;
/** The exhibit's declared width. */
const VIEWPORT = { width: 900, height: 900 };
const RUNS = numArg("runs", 3);
const dpr = numArg("dpr", 2);
const CHURN_MS = 5000;
const WHEEL_STEPS = 60;
const NOTCH = 100;
const LAND_MS = 1500;
/** How far above the viewport the last churning row ends when parked. */
const PARK_MARGIN = 600;
const METRICS = [
  "ScriptDuration",
  "LayoutDuration",
  "RecalcStyleDuration",
  "TaskDuration",
] as const;
type Metric = (typeof METRICS)[number];
type Sample = Record<Metric, number>;
const PHASES = ["mount", "churn", "wheel"] as const;
type Phase = (typeof PHASES)[number];

const r = report(
  "auto-scroll — what the scroll owner costs on a heavy scroller",
);

async function metrics(cdp: CDPSession): Promise<Sample> {
  const { metrics: list } = (await cdp.send("Performance.getMetrics")) as {
    metrics: { name: string; value: number }[];
  };
  const by = new Map(list.map((m) => [m.name, m.value]));
  return Object.fromEntries(
    METRICS.map((m) => {
      const v = by.get(m);
      if (v === undefined) throw new Error(`CDP reported no ${m}`);
      return [m, v * 1000];
    }),
  ) as Sample;
}

function delta(a: Sample, b: Sample): Sample {
  return Object.fromEntries(METRICS.map((m) => [m, b[m] - a[m]])) as Sample;
}

async function runOnce(
  page: Page,
  stage: Stage,
): Promise<Record<Phase, Sample>> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  const t0 = await metrics(cdp);
  await boot(page, pathUrl(STAGES[stage]), {
    marker: '[data-cost-scroller] [data-cost-row="1999"]',
    timeoutMs: 60_000,
    settleMs: 1000,
  });
  const t1 = await metrics(cdp);

  const owned = await page.evaluate(() =>
    document
      .querySelector("[data-cost-scroller]")!
      .hasAttribute("data-scroll-owned"),
  );
  if (owned !== (stage === "owned"))
    throw new Error(`${stage}: the scroller is ${owned ? "" : "not "}owned`);

  // Park the reader by the wheel, every churning row above the viewport
  // with room for them to grow.
  const box = await page.evaluate(() => {
    const b = document
      .querySelector("[data-cost-scroller]")!
      .getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  });
  await page.mouse.move(box.x, box.y);
  const lastChurningBelowTop = () =>
    page.evaluate(() => {
      const sc = document.querySelector("[data-cost-scroller]")!;
      const row = sc.querySelector('[data-cost-row="59"]')!;
      return (
        row.getBoundingClientRect().bottom - sc.getBoundingClientRect().top
      );
    });
  for (let i = 0; (await lastChurningBelowTop()) > -PARK_MARGIN; i++) {
    if (i === 400)
      throw new Error(`${stage}: the wheel never parked below row 59`);
    await page.mouse.wheel(0, NOTCH);
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(LAND_MS);

  const c0 = await metrics(cdp);
  await page.evaluate(() => {
    (window as unknown as { __ownerCostChurn?: boolean }).__ownerCostChurn =
      true;
  });
  await page.waitForTimeout(CHURN_MS);
  await page.evaluate(() => {
    (window as unknown as { __ownerCostChurn?: boolean }).__ownerCostChurn =
      false;
  });
  await page.waitForTimeout(300);
  const c1 = await metrics(cdp);
  const ticks = await page.evaluate(() => {
    const t = document.querySelector('[data-cost-row="0"]')?.textContent ?? "";
    return Number(/tick (\d+)/.exec(t)?.[1] ?? NaN);
  });
  const scrollTop = await page.evaluate(
    () => document.querySelector("[data-cost-scroller]")!.scrollTop,
  );
  const below = await lastChurningBelowTop();
  console.log(
    `${stage}: churn ${ticks} frames, scrollTop after ${scrollTop}, row 59 ends ${(-below).toFixed(0)} px above the viewport`,
  );
  if (below > 0)
    throw new Error(`${stage}: the churning rows reached the viewport`);

  const w0 = await metrics(cdp);
  for (let i = 0; i < WHEEL_STEPS; i++) {
    await page.mouse.wheel(0, NOTCH);
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(LAND_MS);
  const w1 = await metrics(cdp);
  await cdp.detach();
  return {
    mount: delta(t0, t1),
    churn: delta(c0, c1),
    wheel: delta(w0, w1),
  };
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

const samples: Record<Stage, Record<Phase, Sample>[]> = {
  owned: [],
  unowned: [],
};

await withBrowser(async (h) => {
  for (let run = 0; run < RUNS; run++) {
    for (const stage of (run % 2 === 0
      ? ["owned", "unowned"]
      : ["unowned", "owned"]) as Stage[]) {
      const { page } = await h.session({
        viewport: VIEWPORT,
        deviceScaleFactor: dpr,
      });
      samples[stage].push(await runOnce(page, stage));
      await page.close();
    }
  }
});

console.log(`\nmedians of ${RUNS} runs, ms @${dpr}x (owned / unowned, Δ%)`);
for (const phase of PHASES) {
  const cells = METRICS.map((m) => {
    const o = median(samples.owned.map((s) => s[phase][m]));
    const u = median(samples.unowned.map((s) => s[phase][m]));
    if (u === 0) return `${m.replace("Duration", "")} ${o.toFixed(0)} / 0`;
    const pct = ((o - u) / u) * 100;
    return `${m.replace("Duration", "")} ${o.toFixed(0)} / ${u.toFixed(0)} (${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%)`;
  });
  console.log(`${phase.padEnd(6)} ${cells.join("  ")}`);
}
r.ok(
  "both stages ran",
  samples.owned.length === RUNS && samples.unowned.length === RUNS,
);
await r.finish();
