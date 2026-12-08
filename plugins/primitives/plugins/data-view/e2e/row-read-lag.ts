/**
 * How late a list row's own reads land, split in two (B0 of
 * research/2026-12-08-global-conversation-progress-on-the-row.md), from the
 * deploy's `row-reads` clientLog channel (network/live's `row-read-lag`):
 *
 *  - settle: the row seen on screen (its first crossing in) → the list
 *    publishing it as on screen to its `LiveRowsHost` (`seen`), and the row
 *    drawn (enrolled) → published (`drawn`; a windowed list draws its
 *    overscan before it is seen);
 *  - answer: published → the first answer of each read made for the row —
 *    a batched `useLive(c, { id })` (`tuple` lines: the `{ ids }` tuple's
 *    size, how many of its ids were answered before it started and so were
 *    loaded again, and the tuple's own load time) or a `rowRead` field.
 *
 * Two lists, each scrolled slowly down, flung to the end, and scrolled
 * slowly back up:
 *  1. the agent manager sidebar's Queue (`/agents`; its rows' chips and
 *     rings are batched row reads);
 *  2. the file explorer over a throwaway folder of `--folders` folders (its
 *     Size column is a `rowRead` value field, `host-fs.peek` per folder).
 *
 * The page turns the measurement on through its debug flag
 * (`s:live.row-read-lag:`) before load; nothing is written to the deploy's
 * data. The folder is made under the OS temp dir and removed after.
 *
 *   ./equin run plugins/primitives/plugins/data-view/e2e/row-read-lag.ts \
 *     [--only queue|files] [--folders 400] [--out <prefix>] [--headed]
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "playwright";
import {
  arg,
  boot,
  numArg,
  onBeforeFinish,
  pathUrl,
  report,
  snap,
  targetNamespace,
  withBrowser,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import { worktreeDataDir } from "@plugins/infra/plugins/paths/core";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";

export const e2e = {
  kind: "tool",
  target: "build",
  writes: false,
  run: {
    manual: ["timing"],
    why: "A latency measurement: its numbers mean something only on a quiet host, read by a person.",
  },
} satisfies E2eScript;

const OUT = arg("out") ?? join(tmpdir(), "row-read-lag");
const ONLY = arg("only");
const FOLDERS = numArg("folders", 400);
if (ONLY !== undefined && ONLY !== "queue" && ONLY !== "files") {
  throw new Error(`--only must be queue or files, got ${ONLY}`);
}

const LOG = join(worktreeDataDir(targetNamespace()), "logs", "row-reads.jsonl");
const FLAG_KEY = "s:live.row-read-lag:";
const ROW = "[data-row-key]:not([data-page-placeholder])";

// ── The log ─────────────────────────────────────────────────────────────────

type Settle = {
  k: "settle";
  host: number;
  list: string;
  first: boolean;
  handMs: number | null;
  rows: [string, number | null, number | null][];
};
type Tuple = {
  k: "tuple";
  host: number;
  list: string;
  src: string;
  status: string;
  n: number;
  reloaded: number | null;
  /** Of `reloaded`, ids revived from a kept answer (absent before chunks). */
  revived?: number | null;
  ms: number | null;
  /**
   * [rowKey, id, published → first, wanted → first, seen → first?] (a
   * batched read; the last is null when answered before the row came on
   * screen, absent before B1), or [rowKey, published → first, seen → first?]
   * (a `rowRead` collection field).
   */
  rows: (
    | [string, string, number, number, (number | null)?]
    | [string, number, (number | null)?]
  )[];
};
type Field = {
  k: "field";
  host: number;
  list: string;
  src: string;
  n: number;
  rows: [string, number, (number | null)?][];
};
type Entry = (Settle | Tuple | Field) & { t: number };

async function readLog(since: number): Promise<Entry[]> {
  const text = await readFile(LOG, "utf8").catch((err: unknown) => {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw err;
  });
  const out: Entry[] = [];
  for (const raw of text.split("\n")) {
    if (raw === "") continue;
    const { t, line } = JSON.parse(raw) as { t: number; line: string };
    if (t < since) continue;
    out.push({ ...(JSON.parse(line) as Settle | Tuple | Field), t });
  }
  return out;
}

function stats(xs: readonly number[]): string {
  if (xs.length === 0) return "n=0";
  const s = [...xs].sort((a, b) => a - b);
  const at = (q: number) =>
    s[Math.min(s.length - 1, Math.floor(q * s.length))]!;
  return `n=${s.length} p50=${at(0.5)} p90=${at(0.9)} max=${s.at(-1)} ms`;
}

/** Summarise one phase's lines, per list. */
function summarise(
  r: ReturnType<typeof report>,
  phase: string,
  entries: readonly Entry[],
): void {
  const lists = new Map<string, Entry[]>();
  for (const e of entries) {
    const key = `${e.list} (host ${e.host})`;
    lists.set(key, [...(lists.get(key) ?? []), e]);
  }
  if (lists.size === 0) {
    r.note(`  ${phase}: no row-reads lines`);
    return;
  }
  for (const [list, es] of lists) {
    const seen: number[] = [];
    const drawn: number[] = [];
    const hand: number[] = [];
    const answer: number[] = [];
    const sinceWant: number[] = [];
    /** Seen → first answer, for rows answered after they came on screen. */
    const seenWait: number[] = [];
    let answeredAhead = 0;
    let publishedAhead = 0;
    const noteSeen = (w: number | null | undefined) => {
      if (w === undefined) return; // logged before the seen time was
      if (w === null) answeredAhead += 1;
      else seenWait.push(w);
    };
    const tupleMs: number[] = [];
    const tupleN: number[] = [];
    let tuples = 0;
    let reloaded = 0;
    let revived = 0;
    let fresh = 0;
    for (const e of es) {
      if (e.k === "settle") {
        if (e.first) continue; // the list's first paint, not a scroll
        if (e.handMs !== null) hand.push(e.handMs);
        for (const [, d, s] of e.rows) {
          if (d !== null) drawn.push(d);
          if (s !== null) seen.push(s);
          else publishedAhead += 1;
        }
      } else if (e.k === "tuple") {
        tuples += 1;
        tupleN.push(e.n);
        if (e.ms !== null) tupleMs.push(e.ms);
        if (e.reloaded !== null) {
          reloaded += e.reloaded;
          revived += e.revived ?? 0;
          fresh += e.n - e.reloaded;
        }
        for (const row of e.rows) {
          if (typeof row[1] === "string") {
            const [, , pub, want, w] = row as [
              string,
              string,
              number,
              number,
              (number | null)?,
            ];
            answer.push(pub);
            sinceWant.push(want);
            noteSeen(w);
          } else {
            const [, pub, w] = row as [string, number, (number | null)?];
            answer.push(pub);
            noteSeen(w);
          }
        }
      } else {
        for (const [, ms, w] of e.rows) {
          answer.push(ms);
          noteSeen(w);
        }
      }
    }
    r.note(`  ${phase} · ${list}`);
    r.note(
      `    settle  seen → published   ${stats(seen)}; published before seen: ${publishedAhead}`,
    );
    r.note(`    settle  drawn → published  ${stats(drawn)}`);
    r.note(`    settle  published → host   ${stats(hand)}`);
    r.note(`    answer  published → first  ${stats(answer)}`);
    if (seenWait.length + answeredAhead > 0) {
      r.note(
        `    answer  seen → first       ${stats(seenWait)}; answered before seen: ${answeredAhead}`,
      );
    }
    if (sinceWant.length > 0) {
      r.note(`    answer  wanted → first     ${stats(sinceWant)}`);
    }
    if (tuples > 0) {
      r.note(
        `    tuples  ${tuples} loaded, ids per tuple ${stats(tupleN).replace(" ms", "")}, load ${stats(tupleMs)}; ids loaded again ${reloaded} (${revived} of them revived from a kept answer, read by no tuple) vs new ${fresh}`,
      );
    }
  }
}

// ── Scrolling ───────────────────────────────────────────────────────────────

/**
 * Tags the scroll container of the rows matching `inside`: of the nearest
 * scrollable ancestors of every match, the widest (the page's main list, not
 * a sidebar list beside it).
 */
async function tagScroller(page: Page, inside: string): Promise<void> {
  await page.evaluate((sel) => {
    document
      .querySelectorAll("[data-e2e-scroller]")
      .forEach((el) => el.removeAttribute("data-e2e-scroller"));
    const scrollers = new Set<HTMLElement>();
    for (const start of document.querySelectorAll(sel)) {
      let el: HTMLElement | null = start.parentElement;
      while (el !== null) {
        const s = getComputedStyle(el);
        if (
          /(auto|scroll)/.test(s.overflowY) &&
          el.scrollHeight > el.clientHeight
        ) {
          scrollers.add(el);
          break;
        }
        el = el.parentElement;
      }
    }
    const widest = [...scrollers].sort(
      (a, b) => b.clientWidth - a.clientWidth,
    )[0];
    if (widest === undefined)
      throw new Error(`no scroll container above ${sel}`);
    widest.setAttribute("data-e2e-scroller", "");
  }, inside);
}

async function scrollState(page: Page): Promise<{ top: number; max: number }> {
  return page.evaluate(() => {
    const sc = document.querySelector<HTMLElement>("[data-e2e-scroller]")!;
    return { top: sc.scrollTop, max: sc.scrollHeight - sc.clientHeight };
  });
}

/** Puts the mouse over the scroller, so a wheel scrolls it. */
async function hover(page: Page): Promise<void> {
  const box = await page.locator("[data-e2e-scroller]").boundingBox();
  if (box === null) throw new Error("the scroller is not laid out");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
}

/** Wheels `dy` px every `everyMs` until the end (or `maxSteps`). */
async function wheel(
  page: Page,
  dy: number,
  everyMs: number,
  maxSteps: number,
): Promise<number> {
  await hover(page);
  let steps = 0;
  for (; steps < maxSteps; steps++) {
    const s = await scrollState(page);
    if (dy > 0 ? s.top >= s.max - 1 : s.top <= 0) break;
    await page.mouse.wheel(0, dy);
    await page.waitForTimeout(everyMs);
  }
  return steps;
}

/**
 * Slow down, fling, slow back up — each phase's lines summarised apart.
 * Between phases the list rests long enough for every read to answer.
 */
async function scrollPhases(
  page: Page,
  r: ReturnType<typeof report>,
  name: string,
): Promise<void> {
  const rest = () => page.waitForTimeout(3000);
  const phases: [string, () => Promise<number>][] = [
    // ~one row per step, the pace of someone reading.
    ["slow down", () => wheel(page, 60, 200, 60)],
    // Back to the top at once, then a fling to the end.
    [
      "fling",
      async () => {
        await page.evaluate(() => {
          document.querySelector<HTMLElement>(
            "[data-e2e-scroller]",
          )!.scrollTop = 0;
        });
        await rest();
        return wheel(page, 600, 16, 80);
      },
    ],
    ["slow back up", () => wheel(page, -60, 200, 60)],
  ];
  for (const [phase, run] of phases) {
    const start = Date.now();
    const steps = await run();
    await rest();
    // clientLog flushes 250 ms after its last line; leave it a margin.
    await page.waitForTimeout(1000);
    const s = await scrollState(page);
    r.note(
      `${name} · ${phase}: ${steps} wheel steps, scrollTop ${Math.round(s.top)} / ${Math.round(s.max)}`,
    );
    summarise(r, phase, await readLog(start));
    await snap(page, OUT, `${name}-${phase.replace(/\s+/g, "-")}`);
  }
}

async function enableFlag(page: Page): Promise<void> {
  await page.addInitScript((key) => {
    // about:blank and other opaque origins have no storage.
    if (!location.protocol.startsWith("http")) return;
    localStorage.setItem(key, JSON.stringify({ v: true, ts: Date.now() }));
  }, FLAG_KEY);
}

// ── Run ─────────────────────────────────────────────────────────────────────

const r = report("row read lag — settle vs answer, per row");
r.note(`log: ${LOG}`);

const fixture = mkdtempSync(join(tmpdir(), "row-read-lag-"));
onBeforeFinish(async () => rmSync(fixture, { recursive: true, force: true }));
for (let i = 0; i < FOLDERS; i++) {
  const dir = join(fixture, `dir-${String(i).padStart(4, "0")}`);
  mkdirSync(dir);
  writeFileSync(join(dir, "a.txt"), "x".repeat(1 + (i % 50)));
}

await withBrowser(async (h) => {
  if (ONLY !== "files") {
    const { page } = await h.session({
      viewport: { width: 1440, height: 900 },
    });
    await enableFlag(page);
    await boot(page, pathUrl("/agents"), {
      marker: '[data-part="dv.group-header"]',
      timeoutMs: 60_000,
      settleMs: 3000,
    });
    await tagScroller(page, '[data-part="dv.group-header"]');
    const loaded = await readLog(0);
    r.ok(
      "the page logs row-reads (flag on, build instrumented)",
      loaded.length > 0,
      `no line in ${LOG}`,
    );
    await scrollPhases(page, r, "queue");
    await page.close();
  }
  if (ONLY !== "queue") {
    const { page } = await h.session({
      viewport: { width: 1440, height: 900 },
    });
    await enableFlag(page);
    await boot(page, pathUrl(`/files/browse/${encodeURIComponent(fixture)}`), {
      marker: ROW,
      timeoutMs: 60_000,
      settleMs: 3000,
    });
    await tagScroller(page, ROW);
    await scrollPhases(page, r, "files");
    await page.close();
  }
});

await r.finish();
