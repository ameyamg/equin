/**
 * What a scroll costs a windowed list whose scroller the scroll owner owns,
 * against the same list unowned (react-virtual writing for itself): the
 * `virtual-rows/owned-window` exhibit's `long` and `long-unowned` columns,
 * 600 rows of one to three lines. The reader wheels down then up through
 * them (rows first measured on the way, above them on the way up); Chrome's
 * own counters (CDP `Performance.getMetrics`) give the main thread's script,
 * layout and style time over the whole scroll, per run.
 *
 * `--exhibit` / `--columns` measure another exhibit drawn the same way (each
 * column a `[data-stage]` holding one scroller of rows): data-view's
 * `data-view/owned-list` with `--columns list,list-unowned` is a grouped,
 * paged DataView list owned and not.
 *
 * `--path <route>` measures one real list instead, its scroller the first
 * row's scrolling ancestor; run it on a build that owns the list and on one
 * that does not to compare (`--label` names the line).
 *
 *   ./equin run plugins/primitives/plugins/virtual-rows/e2e/owned-scroll-cost.ts [--runs 3]
 *     [--exhibit virtual-rows/owned-window] [--columns long,long-unowned]
 *     [--path <route> [--label <name>]]
 */
import {
  arg,
  boot,
  pathUrl,
  report,
  withBrowser,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";

export const e2e = {
  kind: "test",
  target: "build",
  writes: false,
  run: {
    manual: ["timing"],
    why: "Measures main-thread time over a real scroll: a loaded host moves the numbers, so it reports and gates nothing unattended.",
  },
} satisfies E2eScript;

const EXHIBIT = arg("exhibit") ?? "virtual-rows/owned-window";
const PATH = arg("path");
const COLUMNS =
  PATH !== undefined
    ? [arg("label") ?? PATH]
    : (arg("columns") ?? "long,long-unowned").split(",");
const METRICS = [
  "ScriptDuration",
  "LayoutDuration",
  "RecalcStyleDuration",
  "TaskDuration",
] as const;
const STEPS = 40;
const STEP_PX = 240;

const runs = Number(arg("runs") ?? "3");
const r = report(
  `virtual-rows — scroll cost, owned vs unowned (${PATH ?? EXHIBIT})`,
);
const fmt = (s: number) => `${(s * 1000).toFixed(0)} ms`;

await withBrowser(async (h) => {
  const totals: Record<string, Record<string, number[]>> = {};
  for (let run = 0; run < runs; run++) {
    for (const column of COLUMNS) {
      const { page } = await h.session({
        viewport: { width: 1728, height: 963 },
        deviceScaleFactor: 2,
      });
      const base = PATH !== undefined ? "body" : `[data-stage="${column}"]`;
      await boot(page, pathUrl(PATH ?? `/debug/exhibit-stage/${EXHIBIT}`), {
        marker: `${base} :is([data-row], [data-row-key])`,
        timeoutMs: 60_000,
        settleMs: 1000,
      });
      const at = await page.evaluate(
        ({ base, own }) => {
          const root = document.querySelector<HTMLElement>(base)!;
          const scrolls = (el: HTMLElement) =>
            /(auto|scroll)/.test(getComputedStyle(el).overflowY);
          let sc: HTMLElement | null = own
            ? root.querySelector<HTMLElement>("[data-row], [data-row-key]")
            : [...root.querySelectorAll<HTMLElement>("*")].find(scrolls)!;
          while (own && sc !== null && !scrolls(sc)) sc = sc.parentElement;
          if (sc === null) throw new Error("no scroller found");
          const v = sc.getBoundingClientRect();
          return { x: v.left + v.width / 2, y: v.top + v.height / 2 };
        },
        { base, own: PATH !== undefined },
      );
      await page.mouse.move(at.x, at.y);
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Performance.enable");
      const read = async () => {
        const { metrics } = await cdp.send("Performance.getMetrics");
        return Object.fromEntries(metrics.map((m) => [m.name, m.value]));
      };
      const before = await read();
      for (const dir of [1, -1])
        for (let i = 0; i < STEPS; i++) {
          await page.mouse.wheel(0, dir * STEP_PX);
          await page.waitForTimeout(50);
        }
      await page.waitForTimeout(500);
      const after = await read();
      for (const m of METRICS) {
        ((totals[column] ??= {})[m] ??= []).push(
          (after[m] ?? 0) - (before[m] ?? 0),
        );
      }
      await page.close();
    }
  }
  for (const column of COLUMNS) {
    const t = totals[column]!;
    r.note(
      `${column}: ${METRICS.map((m) => `${m.replace("Duration", "")} ${t[m]!.map(fmt).join(" / ")}`).join("; ")}`,
    );
  }
  r.ok("measured", true, `${runs} run(s) of ${2 * STEPS} wheel steps each`);
});

await r.finish();
