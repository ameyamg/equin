// The long frames of opening `exhibits/in-surface-parts` (eight grouped
// DataViews of the exhibits catalog, ~160 groups): per round, how long the
// page took to show its last stage's rows, its longest animation frame, the
// total of its long frames, how many ResizeObserver callbacks ran in them and
// how many ResizeObservers the page made.
//
// Opened by report-1796767780-27ovyy: one `useElementSize` observer per hook
// had the browser run ~357 callbacks in one rendering step, each paying an
// after-layout snapshot of every observation — 18–24 s frames.
//
//   ./equin run plugins/plugin-meta/plugins/exhibits/e2e/in-surface-parts-frames.ts [--rounds 3] [--throttle 4]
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

interface Frame {
  ms: number;
  resizeCallbacks: number;
}

interface Probe {
  __frames: Frame[];
  __observers: number;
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
      const Native = window.ResizeObserver;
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
    const t0 = Date.now();
    await page.goto(
      pathUrl("/debug/exhibit-stage/exhibits/in-surface-parts;width=640"),
    );
    await page
      .locator('[data-stage="table-edge"] [data-row-key]')
      .first()
      .waitFor({ timeout: 120_000 });
    const readyMs = Date.now() - t0;
    await page.waitForTimeout(3000);
    const stats = await page.evaluate(() => {
      const w = window as unknown as Probe;
      const frames = w.__frames;
      return {
        longestMs: Math.max(0, ...frames.map((f) => f.ms)),
        longFramesMs: frames.reduce((a, f) => a + f.ms, 0),
        resizeCallbacks: frames.reduce((a, f) => a + f.resizeCallbacks, 0),
        observersMade: w.__observers,
      };
    });
    console.log(JSON.stringify({ round, throttle, readyMs, ...stats }));
    await page.close();
  }
  r.ok("measured every round", true);
});
