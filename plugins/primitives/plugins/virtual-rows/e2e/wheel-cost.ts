/**
 * What a wheel notch costs a real windowed list, per notch: frames that miss
 * a 60 Hz vsync (rAF gap over 25 ms), the main thread's busy time (CDP
 * `Performance.getMetrics` TaskDuration / ScriptDuration / Layout / style),
 * how many rows mount and how many row elements React touches per notch
 * (a MutationObserver on the scroller: rows added / removed, and the rows
 * whose subtree changed). `--profile 1` adds a CPU profile's top functions
 * (inclusive and self, ms per notch) — a profile slows the page ~2×, so its
 * per-notch busy time is not comparable with a run without it.
 *
 * Compare per notch, never totals across runs: a loaded host moves them 2–4×.
 *
 *   ./equin run plugins/primitives/plugins/virtual-rows/e2e/wheel-cost.ts \
 *     (--path /jukebox/songs | --url http://equin.localhost:<port>/jukebox/songs) [--runs 3] [--notches 60] [--step 100] [--gap 16] [--profile 1] [--top 30]
 */
import type { Page } from "playwright";
import {
  arg,
  boot,
  numArg,
  pageUrl,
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
    why: "Measures main-thread time over a real wheel scroll: a diagnosis, not a gate.",
  },
} satisfies E2eScript;

/** The list's route: `--path <route>` on this checkout's build, or the
 *  path of `--url` (another deploy, e.g. main, to compare against). */
const PATH = arg("path");
const RUNS = numArg("runs", 3);
const NOTCHES = numArg("notches", 60);
const STEP = numArg("step", 100);
/** ms between two notches. */
const GAP = numArg("gap", 16);
const PROFILE = numArg("profile", 0) === 1;
const TOP = numArg("top", 30);
/** Where to write the raw CPU profile (`--profile 1`), for a call-path read. */
const PROFILE_OUT = arg("profile-out");
const MARKER = arg("marker") ?? "[data-virtual-key]";
const WINDOWS = numArg("windows", 0) === 1;
const RENDERS = numArg("renders", 0) === 1 || arg("why") !== undefined;
/** Components whose renders are explained (props, hook index, context). */
const WHY = (arg("why") ?? "").split(",").filter(Boolean);

/** Counts, per component name, the function components React ran in each
 *  commit (the PerformedWork flag), through a stand-in devtools hook. */
function renderProbe(why: string[]): void {
  const counts: Record<string, number> = {};
  (window as unknown as { __renders: Record<string, number> }).__renders =
    counts;
  // A fiber that was the current one at the last commit too was not
  // re-entered (React clones what it works on): its flags are stale.
  let prev = new WeakSet<object>();
  let commitNames = new Set<string>();
  let next = new WeakSet<object>();
  const walk = (
    f: {
      tag: number;
      flags: number;
      type: {
        displayName?: string;
        name?: string;
        type?: { name?: string };
        render?: { name?: string };
      } | null;
      child: unknown;
      sibling: unknown;
    } | null,
  ) => {
    while (f !== null) {
      next.add(f);
      if (
        !prev.has(f) &&
        (f.tag === 0 || f.tag === 11 || f.tag === 15 || f.tag === 14) &&
        (f.flags & 1) !== 0
      ) {
        const t = f.type;
        const n =
          t?.displayName ??
          t?.name ??
          t?.type?.name ??
          t?.render?.name ??
          "(anon)";
        counts[n || "(anon)"] = (counts[n || "(anon)"] ?? 0) + 1;
        commitNames.add(n);
        const alt = (
          f as unknown as { alternate: Record<string, unknown> | null }
        ).alternate;
        if (why.includes(n) && alt !== null) {
          const ff = f as unknown as Record<string, unknown>;
          const reasons: string[] = [];
          if (ff.memoizedProps !== alt.memoizedProps) {
            const a = alt.memoizedProps as Record<string, unknown>;
            const b = ff.memoizedProps as Record<string, unknown>;
            const keys = Object.keys(b).filter((k) => a?.[k] !== b[k]);
            reasons.push(`props:${keys.join("|") || "(same values)"}`);
          }
          let h = ff.memoizedState as {
            memoizedState: unknown;
            next: unknown;
          } | null;
          let g = alt.memoizedState as {
            memoizedState: unknown;
            next: unknown;
          } | null;
          for (let i = 0; h !== null && g !== null; i++) {
            if (h.memoizedState !== g.memoizedState) {
              const v = h.memoizedState;
              // effects and memos change identity on deps; state/refs matter
              const isEffect =
                v !== null &&
                typeof v === "object" &&
                "create" in (v as object);
              const desc = (x: unknown): string =>
                x === null || typeof x !== "object"
                  ? (JSON.stringify(x)?.slice(0, 60) ?? String(x))
                  : Array.isArray(x)
                    ? `[${x.length}:${x
                        .slice(0, 2)
                        .map((y) =>
                          typeof y === "object" && y !== null
                            ? Object.keys(y).slice(0, 5).join(",")
                            : String(y).slice(0, 30),
                        )
                        .join(";")}]`
                    : `{${Object.keys(x).slice(0, 6).join(",")}}`;
              if (!isEffect)
                reasons.push(`hook${i}=${desc(v)}<-${desc(g.memoizedState)}`);
            }
            h = h.next as never;
            g = g.next as never;
          }
          let d =
            (
              ff.dependencies as {
                firstContext: {
                  context: { displayName?: string };
                  memoizedValue: unknown;
                  next: unknown;
                } | null;
              } | null
            )?.firstContext ?? null;
          let e =
            (
              alt.dependencies as {
                firstContext: {
                  context: unknown;
                  memoizedValue: unknown;
                  next: unknown;
                } | null;
              } | null
            )?.firstContext ?? null;
          for (let i = 0; d !== null && e !== null; i++) {
            if (d.memoizedValue !== e.memoizedValue)
              reasons.push(`ctx${i}:${d.context.displayName ?? "?"}`);
            d = d.next as never;
            e = e.next as never;
          }
          const k = `${n} ${reasons.join(" ")}`;
          counts["WHY " + k] = (counts["WHY " + k] ?? 0) + 1;
        }
      }
      walk(f.child as never);
      f = f.sibling as never;
    }
  };
  (
    window as unknown as Record<string, unknown>
  ).__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    renderers: new Map(),
    inject: () => 1,
    checkDCE: () => {},
    onCommitFiberRoot: (_id: number, root: { current: never }) => {
      next = new WeakSet();
      counts["(commits)"] = (counts["(commits)"] ?? 0) + 1;
      commitNames = new Set();
      walk(root.current);
      // The outermost-looking component of the commit: its first rendered
      // name that is in the list of usual roots, else a sample.
      const tag =
        ["DataViewBodyInner", "VirtualRows", "ListEntry", "RowActions"].find(
          (x) => commitNames.has(x),
        ) ??
        [...commitNames][0] ??
        "(none)";
      counts["(commit led by) " + tag] =
        (counts["(commit led by) " + tag] ?? 0) + 1;
      prev = next;
    },
    onCommitFiberUnmount: () => {},
    onPostCommitFiberRoot: () => {},
  };
}

interface Probe {
  __rafGaps: number[];
  __mut: {
    added: number;
    removed: number;
    touched: number;
    over: number;
    scrollEnds: number;
  };
  __mutStart: (sc: Element) => void;
}

/** rAF gaps and a MutationObserver over the scroller, started on demand. */
function probe(): void {
  const w = window as unknown as Probe;
  w.__rafGaps = [];
  let last = 0;
  const tick = (t: number) => {
    if (last !== 0) w.__rafGaps.push(t - last);
    last = t;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  w.__mut = { added: 0, removed: 0, touched: 0, over: 0, scrollEnds: 0 };
  // Hover changes the pointer did not make (it rests; the content moves
  // under it) and the scroll ends: how often a scroll re-hovers per notch.
  document.addEventListener("pointerover", () => w.__mut.over++, true);
  w.__mutStart = (sc: Element) => {
    sc.addEventListener("scrollend", () => w.__mut.scrollEnds++);
    new MutationObserver((records) => {
      const rows = new Set<Element>();
      for (const r of records) {
        for (const n of r.addedNodes)
          if (n instanceof Element && n.hasAttribute("data-virtual-key"))
            w.__mut.added++;
        for (const n of r.removedNodes)
          if (n instanceof Element && n.hasAttribute("data-virtual-key"))
            w.__mut.removed++;
        const t =
          r.target instanceof Element ? r.target : r.target.parentElement;
        const row = t?.closest("[data-virtual-key]");
        if (row && !(r.type === "childList" && row === t && r.target === row))
          rows.add(row);
      }
      w.__mut.touched += rows.size;
    }).observe(sc, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
  };
}

interface ProfileNode {
  id: number;
  callFrame: { functionName: string; url: string; lineNumber: number };
  children?: number[];
}
interface Profile {
  nodes: ProfileNode[];
  samples: number[];
  timeDeltas: number[];
}

function summarize(profile: Profile, units: number): void {
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const parent = new Map<number, number>();
  for (const n of profile.nodes)
    for (const c of n.children ?? []) parent.set(c, n.id);
  const nm = (n: ProfileNode) =>
    `${n.callFrame.functionName || "(anon)"} ${n.callFrame.url.split("/").slice(-2).join("/").split("?")[0]}:${n.callFrame.lineNumber + 1}`;
  const self = new Map<string, number>();
  const incl = new Map<string, number>();
  for (let i = 0; i < profile.samples.length; i++) {
    const dt = (profile.timeDeltas[i + 1] ?? 0) / 1000;
    const leaf = byId.get(profile.samples[i]!)!;
    if (leaf.callFrame.functionName === "(idle)") continue;
    self.set(nm(leaf), (self.get(nm(leaf)) ?? 0) + dt);
    const seen = new Set<string>();
    for (
      let id: number | undefined = leaf.id;
      id !== undefined;
      id = parent.get(id)
    )
      seen.add(nm(byId.get(id)!));
    for (const s of seen) incl.set(s, (incl.get(s) ?? 0) + dt);
  }
  const top = (m: Map<string, number>) =>
    [...m].sort((a, b) => b[1] - a[1]).slice(0, TOP);
  console.log("\ninclusive, ms per notch:");
  for (const [k, v] of top(incl))
    console.log(`  ${(v / units).toFixed(2).padStart(7)}  ${k}`);
  console.log("\nself, ms per notch:");
  for (const [k, v] of top(self))
    console.log(`  ${(v / units).toFixed(2).padStart(7)}  ${k}`);
}

async function scrollerCenter(page: Page): Promise<{ x: number; y: number }> {
  return page.evaluate((marker) => {
    const scrolls = (el: HTMLElement) =>
      /(auto|scroll)/.test(getComputedStyle(el).overflowY) &&
      el.scrollHeight > el.clientHeight;
    let sc = document.querySelector<HTMLElement>(marker);
    while (sc !== null && !scrolls(sc)) sc = sc.parentElement;
    if (sc === null) throw new Error("no scroller found");
    (window as unknown as Probe).__mutStart(sc);
    const v = sc.getBoundingClientRect();
    return { x: v.left + v.width / 2, y: v.top + v.height / 2 };
  }, MARKER);
}

const r = report(
  `virtual-rows — wheel cost per notch (${PATH ?? "--url's page"})`,
);
const metrics = [
  "TaskDuration",
  "ScriptDuration",
  "LayoutDuration",
  "RecalcStyleDuration",
] as const;

await withBrowser(async (h) => {
  const lines: string[] = [];
  for (let run = 0; run < RUNS; run++) {
    const { page } = await h.session({
      viewport: { width: 1728, height: 963 },
      deviceScaleFactor: 2,
    });
    await page.addInitScript(probe);
    if (RENDERS) await page.addInitScript(renderProbe, WHY);
    await boot(page, pageUrl(PATH), {
      marker: MARKER,
      timeoutMs: 60_000,
      settleMs: 1500,
    });
    const at = await scrollerCenter(page);
    await page.mouse.move(at.x, at.y);
    await page.waitForTimeout(500);
    if (WINDOWS)
      await page.evaluate((marker) => {
        // Every window's virtualizer (found from its sizer's fiber): count
        // its notifies (sync or not, and whether its range moved) and the
        // row sizes it learns that differ from what it had.
        let sc = document.querySelector<HTMLElement>(marker);
        while (
          sc !== null &&
          !(
            /(auto|scroll)/.test(getComputedStyle(sc).overflowY) &&
            sc.scrollHeight > sc.clientHeight
          )
        )
          sc = sc.parentElement;
        const sizers = [
          ...sc!.querySelectorAll<HTMLElement>("div.relative.w-full"),
        ].filter((d) => d.style.height);
        const stats = {
          windows: 0,
          notifySync: 0,
          notifyAsync: 0,
          rangeMoved: 0,
          resized: 0,
          resizedSame: 0,
          deltas: [] as number[],
        };
        (window as unknown as { __win: typeof stats }).__win = stats;
        for (const el of sizers) {
          const k = Object.keys(el).find((x) => x.startsWith("__reactFiber$"))!;
          let f =
            (
              el as unknown as Record<
                string,
                {
                  type?: { name?: string };
                  return: unknown;
                  memoizedState: unknown;
                }
              >
            )[k] ?? null;
          while (f && f.type?.name !== "VirtualRows") f = f.return as never;
          if (!f) continue;
          let h = f.memoizedState as {
            memoizedState: unknown;
            next: unknown;
          } | null;
          let inst: Record<string, unknown> | null = null;
          while (h) {
            const v = h.memoizedState as Record<string, unknown> | null;
            if (
              v &&
              typeof v === "object" &&
              typeof v.getVirtualItems === "function"
            ) {
              inst = v;
              break;
            }
            h = h.next as never;
          }
          if (!inst) continue;
          stats.windows++;
          const I = inst as {
            notify: (s: boolean) => void;
            resizeItem: (i: number, s: number) => void;
            range: { startIndex: number; endIndex: number } | null;
            measurementsCache: { size: number }[];
          };
          const notify = I.notify;
          let last = "";
          I.notify = (sync: boolean) => {
            if (sync) stats.notifySync++;
            else stats.notifyAsync++;
            const r = I.range
              ? `${I.range.startIndex}-${I.range.endIndex}`
              : "";
            if (r !== last) stats.rangeMoved++;
            last = r;
            notify(sync);
          };
          const resize = I.resizeItem.bind(I);
          I.resizeItem = (i: number, size: number) => {
            const prev = I.measurementsCache[i]?.size;
            if (prev === size) stats.resizedSame++;
            else {
              stats.resized++;
              if (stats.deltas.length < 20)
                stats.deltas.push(size - (prev ?? 0));
            }
            resize(i, size);
          };
        }
      }, MARKER);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable");
    const read = async () =>
      Object.fromEntries(
        (await cdp.send("Performance.getMetrics")).metrics.map((m) => [
          m.name,
          m.value,
        ]),
      );
    if (PROFILE) {
      await cdp.send("Profiler.enable");
      await cdp.send("Profiler.setSamplingInterval", { interval: 100 });
      await cdp.send("Profiler.start");
    }
    // The host's own share: frames over 25 ms while the page sits still,
    // over the same span a scroll takes.
    await page.evaluate(() => {
      (window as unknown as Probe).__rafGaps.length = 0;
    });
    await page.waitForTimeout(2000);
    const idle = await page.evaluate(() => {
      const g = (window as unknown as Probe).__rafGaps;
      return { frames: g.length, slow: g.filter((x) => x > 25).length };
    });
    const wheelStart = Date.now();
    await page.evaluate(() => {
      const w = window as unknown as Probe;
      w.__rafGaps.length = 0;
      w.__mut.added = w.__mut.removed = w.__mut.touched = 0;
      w.__mut.over = w.__mut.scrollEnds = 0;
      const c = (window as unknown as { __renders?: Record<string, number> })
        .__renders;
      if (c) for (const k of Object.keys(c)) delete c[k];
    });
    const before = await read();
    for (let i = 0; i < NOTCHES; i++) {
      await page.mouse.wheel(0, STEP);
      await page.waitForTimeout(GAP);
    }
    const wheelMs = Date.now() - wheelStart;
    await page.waitForTimeout(400);
    const after = await read();
    const probeOut = await page.evaluate(() => {
      const w = window as unknown as Probe;
      return {
        gaps: w.__rafGaps.slice(),
        mut: { ...w.__mut },
        rows: document.querySelectorAll("[data-virtual-key]").length,
      };
    });
    if (RENDERS) {
      const c = await page.evaluate(
        () =>
          (window as unknown as { __renders: Record<string, number> })
            .__renders,
      );
      console.log("components rendered per notch:");
      for (const [k, v] of Object.entries(c)
        .sort((a, b) => b[1] - a[1])
        .slice(0, TOP))
        console.log(`  ${(v / NOTCHES).toFixed(1).padStart(7)}  ${k}`);
    }
    if (WINDOWS) {
      const w = await page.evaluate(
        () => (window as unknown as { __win: Record<string, unknown> }).__win,
      );
      console.log(`windows: ${JSON.stringify(w)} (over ${NOTCHES} notches)`);
    }
    const slow = probeOut.gaps.filter((g) => g > 25).length;
    const per = (m: string) =>
      (((after[m] ?? 0) - (before[m] ?? 0)) * 1000) / NOTCHES;
    lines.push(
      `run ${run + 1}: frames>25ms ${(slow / NOTCHES).toFixed(2)}/notch (${slow} of ${probeOut.gaps.length} frames over ${wheelMs} ms; idle: ${idle.slow} of ${idle.frames} frames in 2 s); ` +
        metrics
          .map((m) => `${m.replace("Duration", "")} ${per(m).toFixed(1)}`)
          .join(", ") +
        ` ms/notch; rows mounted ${probeOut.rows}, added ${(probeOut.mut.added / NOTCHES).toFixed(1)}/notch, removed ${(probeOut.mut.removed / NOTCHES).toFixed(1)}/notch, rows with DOM changes ${(probeOut.mut.touched / NOTCHES).toFixed(1)}/notch; pointerover ${(probeOut.mut.over / NOTCHES).toFixed(1)}/notch, scroll ends ${(probeOut.mut.scrollEnds / NOTCHES).toFixed(1)}/notch`,
    );
    console.log(lines.at(-1));
    if (PROFILE) {
      const { profile } = (await cdp.send("Profiler.stop")) as {
        profile: Profile;
      };
      summarize(profile, NOTCHES);
      if (PROFILE_OUT !== undefined)
        await Bun.write(
          `${PROFILE_OUT}.${run + 1}.cpuprofile`,
          JSON.stringify(profile),
        );
    }
    await cdp.detach();
    await page.close();
  }
  for (const l of lines) r.note(l);
  r.ok("measured", true, `${RUNS} run(s) of ${NOTCHES} notches`);
});
await r.finish();
