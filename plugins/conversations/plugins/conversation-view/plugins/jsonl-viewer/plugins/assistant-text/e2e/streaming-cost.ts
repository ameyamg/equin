/**
 * What drawing a long agent reply as it is written costs the page: the
 * `assistant-text/streaming-reply` exhibit streams a ~16 KB markdown reply
 * into the real streaming prose at the partial-message push rate (a chunk
 * every 110 ms), and this samples the tab's main-thread CPU time (CDP
 * `Performance.getMetrics`, thread ticks) per quarter of the reply, plus its animation
 * frames and the long ones (≥ 50 ms, `long-animation-frame`) with the
 * time they blocked input (`blockingDuration`).
 *
 * The cost per second should stay flat as the reply grows: a quarter-4 cost
 * well above quarter 1 means each chunk redraws what was already written.
 * Reported, not asserted, except `--max-ratio` (fail when the last quarter's
 * main-thread time per second exceeds the first's by more than it).
 *
 *   ./equin run plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/assistant-text/e2e/streaming-cost.ts [--max-ratio 0]
 */
import {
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
    manual: ["arguments"],
    why: "A ~2-minute measurement, run deliberately before and after a change to the streaming prose.",
  },
} satisfies E2eScript;

const MAX_RATIO = numArg("max-ratio", 0);
const PATH = "/debug/exhibit-stage/assistant-text/streaming-reply;width=720";

const r = report("streaming a ~16 KB reply into the streaming prose");

await withBrowser(async (h) => {
  const { page, context } = await h.session({
    viewport: { width: 760, height: 1000 },
  });
  const cdp = await context.newCDPSession(page);
  // Thread CPU time, not wall: a loaded host would inflate wall time with
  // waits for a core, which no change to the page can remove.
  await cdp.send("Performance.enable", { timeDomain: "threadTicks" });
  const metrics = async (): Promise<Record<string, number>> => {
    const { metrics: list } = await cdp.send("Performance.getMetrics");
    return Object.fromEntries(list.map((m) => [m.name, m.value]));
  };

  // The frame counters, installed before the page's own scripts: the stream
  // starts as the exhibit mounts.
  await page.addInitScript(() => {
    const w = window as unknown as { __frames: number; __long: number[] };
    w.__frames = 0;
    w.__long = [];
    const tick = () => {
      w.__frames++;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    new PerformanceObserver((list) => {
      for (const e of list.getEntries())
        w.__long.push(
          (e as PerformanceEntry & { blockingDuration: number })
            .blockingDuration,
        );
    }).observe({ type: "long-animation-frame", buffered: false });
  });
  await page.goto(pathUrl(PATH));
  await page
    .locator('[data-stream-state="streaming"]')
    .waitFor({ timeout: 60_000 });

  const progress = async () => {
    const caption = await page
      .getByText(/^\d+ \/ \d+ characters$/)
      .textContent();
    const m = /^(\d+) \/ (\d+)/.exec(caption ?? "");
    if (!m) throw new Error(`no progress caption: ${caption}`);
    return { shown: Number(m[1]), total: Number(m[2]) };
  };
  const counters = () =>
    page.evaluate(() => {
      const w = window as unknown as { __frames: number; __long: number[] };
      return { frames: w.__frames, long: [...w.__long] };
    });

  interface Mark {
    at: number;
    task: number;
    script: number;
    layout: number;
    style: number;
    frames: number;
    long: number[];
  }
  const mark = async (): Promise<Mark> => {
    const m = await metrics();
    const c = await counters();
    return {
      at: performance.now(),
      task: m.TaskDuration! * 1000,
      script: m.ScriptDuration! * 1000,
      layout: m.LayoutDuration! * 1000,
      style: m.RecalcStyleDuration! * 1000,
      frames: c.frames,
      long: c.long,
    };
  };

  const marks: Mark[] = [await mark()];
  const { total } = await progress();
  for (const quarter of [1, 2, 3, 4]) {
    const target = Math.floor((total * quarter) / 4);
    for (;;) {
      const { shown } = await progress();
      if (shown >= target) break;
      await page.waitForTimeout(100);
    }
    marks.push(await mark());
  }

  const rows: number[] = [];
  for (let q = 1; q <= 4; q++) {
    const a = marks[q - 1]!;
    const b = marks[q]!;
    const secs = (b.at - a.at) / 1000;
    const long = b.long.slice(a.long.length);
    const perSec = (b.task - a.task) / secs;
    rows.push(perSec);
    r.note(
      `quarter ${q} (to ${Math.floor((total * q) / 4)} chars, ${secs.toFixed(1)} s): ` +
        `main thread ${perSec.toFixed(0)} ms/s ` +
        `(script ${((b.script - a.script) / secs).toFixed(0)}, layout ${((b.layout - a.layout) / secs).toFixed(0)}, style ${((b.style - a.style) / secs).toFixed(0)}), ` +
        `${((b.frames - a.frames) / secs).toFixed(0)} frames/s, ` +
        `${long.length} long frames, blocking ${(long.reduce((a, b) => a + b, 0) / secs).toFixed(0)} ms/s (max ${long.length ? Math.max(...long).toFixed(0) : 0} ms)`,
    );
  }
  const ratio = rows[3]! / Math.max(1, rows[0]!);
  r.note(`last / first quarter main-thread time: ${ratio.toFixed(1)}×`);
  if (MAX_RATIO > 0)
    r.ok(
      `last quarter ≤ ${MAX_RATIO}× the first`,
      ratio <= MAX_RATIO,
      `${ratio.toFixed(1)}×`,
    );
});

await r.finish();
