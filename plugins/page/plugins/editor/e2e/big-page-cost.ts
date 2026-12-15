// What a long page costs to open and use, on this build: opens --block cold
// (a fresh tab), then prints
//  - open: the latency ledger's page-load (every on-screen read answered)
//    from this tab's `latency-ledger` log line, and the long animation
//    frames' total until then;
//  - history: the "Edited …" click — its Event Timing duration and the
//    forced style/layout inside its long frames;
//  - edit (--edit): one Enter at the end of the last line and one Backspace
//    (two structural ops): each `blocks/op` request's server time.
//
// Usage:
//   ./equin run plugins/page/plugins/editor/e2e/big-page-cost.ts \
//     --block <page-block-id> [--runs 3] [--edit] [--trace-click]
//     [--content-visibility]
// --trace-click records a Chrome trace around the history click and prints
// its longest style recalcs with what invalidated them; --content-visibility
// is the part-1 experiment (lines off screen skip layout via CSS).
import { readFileSync, existsSync, watch } from "node:fs";
import { worktreeDataDir } from "@plugins/infra/plugins/paths/core";
import { joinAppPath } from "@plugins/infra/plugins/host-fs/plugins/user-path/core";
import {
  flag,
  numArg,
  pathUrl,
  requireArg,
  targetNamespace,
  withBrowser,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";

export const e2e = {
  kind: "tool",
  target: "build",
  writes: true,
  run: {
    manual: ["arguments", "timing"],
    why: "Measures a named long page's open and click costs; needs --block, timings vary with load.",
  },
} satisfies E2eScript;

const block = requireArg("block", "big-page-cost.ts --block <page-block-id>");
const runs = numArg("runs", 3);
const edit = flag("edit");
const traceClick = flag("trace-click");
// Experiment: lay out only the lines near the screen (CSS content-visibility).
const cv = flag("content-visibility");

const ledgerLog = joinAppPath(
  worktreeDataDir(targetNamespace()),
  "logs",
  "latency-ledger.jsonl",
);
function ledgerLines(): string[] {
  if (!existsSync(ledgerLog)) return [];
  return readFileSync(ledgerLog, "utf8").split("\n").filter(Boolean);
}

/** This page's page-load line, the first after line `before`: read when the
 * ledger file changes; throws after 60 s without one. */
function ledgerLineAfter(before: number): Promise<string> {
  const find = () =>
    ledgerLines()
      .slice(before)
      .find((l) => l.includes("page-load") && l.includes(block));
  return new Promise((resolve, reject) => {
    const watcher = watch(ledgerLog, () => {
      const l = find();
      if (l === undefined) return;
      clearTimeout(timer);
      watcher.close();
      resolve(l);
    });
    const timer = setTimeout(() => {
      watcher.close();
      reject(
        new Error(`no page-load line for ${block} in ${ledgerLog} in 60 s`),
      );
    }, 60_000);
    const now = find();
    if (now !== undefined) {
      clearTimeout(timer);
      watcher.close();
      resolve(now);
    }
  });
}

type Loaf = { d: number; forced: number; s: number };

await withBrowser(async (h) => {
  for (let i = 0; i < runs; i++) {
    const { page } = await h.session();
    const cdp = await page.context().newCDPSession(page);
    if (cv)
      await page.addInitScript(() => {
        document.addEventListener("DOMContentLoaded", () => {
          const st = document.createElement("style");
          st.textContent =
            "[data-block-id]{content-visibility:auto;contain-intrinsic-size:auto 28px}";
          document.head.append(st);
        });
      });
    await page.addInitScript(() => {
      const w = window as unknown as { __loaf: Loaf[] };
      w.__loaf = [];
      new PerformanceObserver((l) => {
        for (const e of l.getEntries()) {
          const scripts =
            (
              e as unknown as {
                scripts?: { forcedStyleAndLayoutDuration: number }[];
              }
            ).scripts ?? [];
          w.__loaf.push({
            d: e.duration,
            s: e.startTime,
            forced: scripts.reduce(
              (a, s) => a + s.forcedStyleAndLayoutDuration,
              0,
            ),
          });
        }
      }).observe({ type: "long-animation-frame", buffered: true });
    });
    const before = ledgerLines().length;
    await page.goto(pathUrl(`/pages/page/${block}`), { waitUntil: "load" });
    const line = await ledgerLineAfter(before);
    const loafs = await page.evaluate(
      () => (window as unknown as { __loaf: Loaf[] }).__loaf,
    );
    const msg = JSON.parse(line) as { msg?: string; message?: string };
    console.log(`run ${i + 1}`);
    console.log(`  open: ${msg.msg ?? msg.message ?? line}`);
    console.log(
      `  long frames until then: ${loafs.length}, ${Math.round(loafs.reduce((a, l) => a + l.d, 0))} ms (max ${Math.round(Math.max(0, ...loafs.map((l) => l.d)))} ms)`,
    );
    console.log(
      `  blocks in DOM: ${await page.locator("[data-block-id]").count()}`,
    );

    // The history click.
    await page.waitForTimeout(1500);
    await page.evaluate(() => {
      const w = window as unknown as { __loaf: Loaf[]; __ev: number[] };
      w.__loaf = [];
      w.__ev = [];
      new PerformanceObserver((l) => {
        for (const e of l.getEntries())
          if (e.name === "click" || e.name === "pointerup")
            w.__ev.push(e.duration);
      }).observe({
        type: "event",
        durationThreshold: 16,
      } as PerformanceObserverInit);
    });
    type Ev = {
      name: string;
      ph: string;
      ts: number;
      dur?: number;
      tid: number;
      args?: Record<string, unknown>;
    };
    const evs: Ev[] = [];
    let traceDone: Promise<void> | null = null;
    if (traceClick) {
      cdp.on("Tracing.dataCollected", (e) => {
        for (const r of e.value) evs.push(r as unknown as Ev);
      });
      traceDone = new Promise<void>((r) =>
        cdp.once("Tracing.tracingComplete", () => r()),
      );
      await cdp.send("Tracing.start", {
        traceConfig: {
          recordMode: "recordAsMuchAsPossible",
          traceBufferSizeInKb: 2_000_000,
          includedCategories: [
            "devtools.timeline",
            "disabled-by-default-devtools.timeline",
            "disabled-by-default-devtools.timeline.invalidationTracking",
            "disabled-by-default-devtools.timeline.stack",
          ],
        },
        transferMode: "ReportEvents",
      });
    }
    await page
      .getByRole("button", { name: /^Edited/ })
      .first()
      .click();
    await page.getByRole("dialog").first().waitFor({ timeout: 15_000 });
    await page.waitForTimeout(1000);
    const click = await page.evaluate(() => {
      const w = window as unknown as { __loaf: Loaf[]; __ev: number[] };
      return { ev: w.__ev, loaf: w.__loaf };
    });
    console.log(
      `  history click: event ${Math.round(Math.max(0, ...click.ev))} ms; long frames ${Math.round(click.loaf.reduce((a, l) => a + l.d, 0))} ms, forced style/layout ${Math.round(click.loaf.reduce((a, l) => a + l.forced, 0))} ms`,
    );
    if (traceDone) {
      await cdp.send("Tracing.end");
      await traceDone;
      const byTid = new Map<number, number>();
      for (const e of evs)
        if (e.name === "Layout") byTid.set(e.tid, (byTid.get(e.tid) ?? 0) + 1);
      const tid = [...byTid].sort((a, b) => b[1] - a[1])[0]?.[0];
      const mine = evs.filter((e) => e.tid === tid).sort((a, b) => a.ts - b.ts);
      const open: Ev[] = [];
      const done: Ev[] = [];
      for (const e of mine) {
        if (e.ph === "X") done.push(e);
        else if (e.ph === "B") open.push(e);
        else if (e.ph === "E") {
          const b = open.pop();
          if (b)
            done.push({
              ...b,
              ph: "X",
              dur: e.ts - b.ts,
              args: { ...b.args, ...e.args },
            });
        }
      }
      const heavy = done.filter(
        (e) =>
          (e.name === "Layout" || e.name === "UpdateLayoutTree") &&
          (e.dur ?? 0) > 20_000,
      );
      let prev = mine[0]?.ts ?? 0;
      for (const e of heavy.sort((a, b) => a.ts - b.ts)) {
        const inv = new Map<string, number>();
        for (const v of mine) {
          if (v.ts < prev || v.ts > e.ts || !/Invalidat/.test(v.name)) continue;
          const d = (v.args?.data ?? {}) as {
            reason?: string;
            nodeName?: string;
            stackTrace?: {
              functionName: string;
              url: string;
              lineNumber: number;
              columnNumber: number;
            }[];
          };
          const st = (d.stackTrace ?? [])
            .slice(0, 5)
            .map(
              (f) =>
                `${f.functionName || "(anon)"}@${f.url.split("/").slice(-2).join("/")}:${f.lineNumber}:${f.columnNumber}`,
            )
            .join(" < ");
          const k = `${v.name} ${d.reason ?? ""} ${(d.nodeName ?? "").slice(0, 50)} | ${st}`;
          inv.set(k, (inv.get(k) ?? 0) + 1);
        }
        const stack = JSON.stringify(
          (
            e.args as
              | {
                  beginData?: {
                    stackTrace?: {
                      functionName: string;
                      url: string;
                      lineNumber: number;
                    }[];
                  };
                }
              | undefined
          )?.beginData?.stackTrace
            ?.slice(0, 6)
            .map(
              (f) =>
                `${f.functionName}@${f.url.split("/").slice(-2).join("/")}:${f.lineNumber}`,
            ) ?? "",
        );
        console.log(
          `  ${e.name} ${Math.round((e.dur ?? 0) / 1000)} ms ${JSON.stringify(e.args).slice(0, 200)} stack=${stack}`,
        );
        for (const [k, n] of [...inv].sort((a, b) => b[1] - a[1]).slice(0, 8))
          console.log(`     ${String(n).padStart(6)}x ${k.slice(0, 400)}`);
        prev = e.ts + (e.dur ?? 0);
      }
    }
    await page.keyboard.press("Escape");

    if (edit && i === 0) {
      const times: number[] = [];
      page.on("response", (r) => {
        if (
          r.url().includes("/blocks/op") ||
          r.url().includes("/blocks/patch")
        ) {
          const t = r.request().timing();
          times.push(
            Math.round(
              t.responseEnd > 0
                ? t.responseEnd - t.requestStart
                : t.responseStart - t.requestStart,
            ),
          );
        }
      });
      const last = page.locator("[data-block-text]").last();
      await last.scrollIntoViewIfNeeded();
      await last.click();
      await page.keyboard.press("End");
      await page.keyboard.press("Enter");
      await page.waitForTimeout(2000);
      await page.keyboard.press("Backspace");
      await page.waitForTimeout(3000);
      console.log(`  edit: blocks/op server times ${times.join(", ")} ms`);
    }
    await page.close();
  }
});
