// Row-fold probe: toggles a disclosure twice — a tree row's Expand / Collapse
// button, or a DataView group header — and samples every line on the page,
// so a fold that jumps (no tween), stalls (a long frame swallows it) or
// slides the wrong rows shows up as numbers rather than a feeling.
//
// Usage:
//   ./equin run plugins/primitives/plugins/virtual-rows/plugins/row-fold/e2e/row-fold.ts \
//     --path /agents/tasks --row "Design" [--settle 2000] [--window 2500] [--out /tmp/fold] [--headed]
//   ./equin run …/row-fold.ts --path /agents/all-conversations --group-by Model --group "<model>"
//   ./equin run …/row-fold.ts --path /debug/traces/<id> --trigger "Collapse"
//   ./equin run …/row-fold.ts --path /flashcards --open "Interview" --trigger "Fold"
//
// --row is a tree row's label, matched exactly (a text node of the row reads
// it whole). --trigger finds a fold by its trigger, for a flat list that is
// no tree: the first `aria-expanded` control inside a fold host
// (`[data-row-fold-host]` — every flat-list trigger comes from
// `useRowFold().disclosure`) whose accessible label or text is the given one,
// matched exactly (--nth picks a later one). --group toggles the group header whose text starts with it;
// --group-by first groups the view by that field (View settings) and puts it
// back to None after. --open first presses the button whose accessible name
// starts with it (a card the list sits in, closed on load). Works for any tree renderer (windowed or not, a nested table) and
// for a lazy node: lines are `[data-tree-id]` rows and `[data-tree-placeholder]`
// children (and any `[data-row-fold]` line), positions are viewport tops, and
// a line's visibility is its effective opacity (its own times
// every ancestor's) — whichever box the fold animates.
//
// Two clocks per click. The REAL clock samples every animation frame — the
// frame cadence (measured idle first), long tasks, what actually painted; a
// headless browser on a loaded machine paints a few frames a second, so a
// 200 ms tween there CAN only paint one or two. The TWEEN clock pauses every
// animation the click starts and scrubs it through its duration in 10 steps,
// sampling the lines at each — what a 60 fps display paints, independent of
// this machine. Exit 1 unless, on the tween clock, the lines that appeared or
// went pass through 3+ partial opacities and the first line below passes
// through 3+ offsets between its ends.

import type { Locator, Page } from "playwright";
import {
  arg,
  numArg,
  requireArg,
  requirePage,
  withBrowser,
  report,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import { ELEMENT_TIMEOUT_MS } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/plugins/page-ready/core";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";

export const e2e = {
  kind: "tool",
  target: "build",
  writes: false,
  run: {
    manual: ["arguments", "timing"],
    why: "Per-frame fold probe needing --path and --row/--group.",
  },
} satisfies E2eScript;

const USAGE =
  "--path /agents/tasks [--open <button>] (--row <label> | --trigger <label> [--nth <n>] | --group <label> [--group-by <field>])";
const url = requirePage(USAGE);
const rowLabel = arg("row");
const groupLabel = arg("group");
const groupBy = arg("group-by");
const triggerLabel = arg("trigger");
const openLabel = arg("open");
const nth = numArg("nth", 0);
const label =
  rowLabel ?? triggerLabel ?? groupLabel ?? requireArg("row", USAGE);
const settle = numArg("settle", 2000);
const windowMs = numArg("window", 2500);
const out = arg("out");

/** One frame: ms since the click, and per line [key, offset, opacity]. */
type Frame = [number, [string, number, number][]];

interface Trace {
  /** Sampled on the real clock, every animation frame. */
  frames: Frame[];
  /** Sampled on the tween's own clock: each fold's animations are paused as
   *  they start and scrubbed through their duration — what a 60 fps display
   *  would paint, whatever this machine's frame rate. */
  scrub: Frame[];
  longTasks: [number, number][];
  /** The line the toggle sits in, as first sampled: the line below the fold
   *  is looked for after it. */
  at: string | null;
}

interface Verdict {
  folding: string[];
  foldingIntermediate: number;
  moved: string | null;
  movedIntermediate: number;
  longestGapMs: number;
}

const r = report(`row fold: ${label}`);

/** The first button / radio / option named `name`, polled until it shows. */
async function clickable(page: Page, name: string | RegExp): Promise<Locator> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    for (const role of [
      "menuitemradio",
      "radio",
      "option",
      "button",
    ] as const) {
      const c = page.getByRole(role, { name, exact: typeof name === "string" });
      if ((await c.count()) > 0) return c.first();
    }
    await page.waitForTimeout(250);
  }
  throw new Error(`nothing clickable named ${String(name)}`);
}

/** Group the active DataView by `field` (or `None`) through View settings. */
async function setGroupBy(page: Page, field: string): Promise<void> {
  await (await clickable(page, /^View settings/)).click();
  await (await clickable(page, field)).click();
  await page.keyboard.press("Escape");
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The disclosure to toggle, and the element positions are measured from. */
async function findTrigger(
  page: Page,
): Promise<{ trigger: Locator; hover: Locator }> {
  if (triggerLabel !== undefined) {
    const triggers = page.locator("[data-row-fold-host] [aria-expanded]");
    const named = triggers.filter({
      hasText: new RegExp(`^\\s*${escapeRegExp(triggerLabel)}\\s*$`),
    });
    const byLabel = page.locator(
      `[data-row-fold-host] [aria-expanded][aria-label=${JSON.stringify(triggerLabel)}]`,
    );
    const trigger = byLabel.or(named).nth(nth);
    try {
      await trigger.waitFor({ timeout: ELEMENT_TIMEOUT_MS });
    } catch (err) {
      const names = await triggers.evaluateAll((els) =>
        els
          .slice(0, 40)
          .map((el) =>
            (el.getAttribute("aria-label") ?? el.textContent ?? "")
              .replace(/\s+/g, " ")
              .trim()
              .slice(0, 40),
          ),
      );
      console.log(
        `no fold trigger reads "${triggerLabel}"; triggers here: ${names.join(" | ")}`,
      );
      throw err;
    }
    // Pinned by a mark of its own: its label may flip with the toggle
    // ("Collapse" → "Expand"), and the second click must hit the same one.
    await trigger.evaluate((el) => el.setAttribute("data-row-fold-probe", ""));
    const pinned = page.locator("[data-row-fold-probe]");
    // Hover the row the trigger sits in (its fold box), so a hover-revealed
    // trigger stays shown.
    const row = pinned.locator("xpath=ancestor::*[@data-row-fold][1]");
    return { trigger: pinned, hover: (await row.count()) > 0 ? row : pinned };
  }
  if (groupLabel !== undefined) {
    // A group header: the section's own `aria-expanded` trigger.
    const header = page
      .locator("[aria-expanded]")
      .filter({ hasText: new RegExp(`^\\s*${groupLabel}`) })
      .first();
    try {
      await header.waitFor({ timeout: ELEMENT_TIMEOUT_MS });
    } catch (err) {
      const texts = await page.locator("[aria-expanded]").allInnerTexts();
      console.log(
        `no group header starts "${groupLabel}"; headers here: ${texts.map((t) => t.replace(/\s+/g, " ").trim().slice(0, 40)).join(" | ")}`,
      );
      throw err;
    }
    return { trigger: header, hover: header };
  }
  const treeRow = page
    .locator("[data-tree-row]")
    .filter({ has: page.getByText(label, { exact: true }) })
    .first();
  try {
    await treeRow.waitFor({ timeout: ELEMENT_TIMEOUT_MS });
  } catch (err) {
    // Name the rows there are, so a wrong --row is a one-step fix.
    const labels = await page
      .locator("[data-tree-row]")
      .evaluateAll((rows) =>
        rows.slice(0, 40).map((r) => (r.textContent ?? "").trim().slice(0, 40)),
      );
    console.log(
      `no tree row reads "${label}"; rows here: ${labels.join(" | ")}`,
    );
    throw err;
  }
  return {
    trigger: treeRow.getByRole("button", { name: /^(Expand|Collapse)$/ }),
    hover: treeRow,
  };
}

await withBrowser(async (h) => {
  const { page } = await h.session({});
  await page.goto(url, { waitUntil: "domcontentloaded" });
  if (groupBy !== undefined) {
    await page.waitForTimeout(settle);
    await setGroupBy(page, groupBy);
  }
  if (openLabel !== undefined) {
    await page
      .getByRole("button", {
        name: new RegExp(`^\\s*${escapeRegExp(openLabel)}`),
      })
      .first()
      .click({ timeout: ELEMENT_TIMEOUT_MS });
  }
  const { trigger: toggle, hover } = await findTrigger(page);
  // The lines sampled are the trigger's list: the outermost fold host around
  // it (a grouped list's sections host holds its sections' row hosts), read
  // from the row the trigger sits in (a hover-revealed chevron may not be
  // drawn yet). Row keys are unique only within a list — another list on the
  // page (the agent manager's Queue sidebar) draws rows keyed by the same
  // task ids.
  await hover.evaluate((el) => {
    let host: Element | null = null;
    for (let at = el.closest("[data-row-fold-host]"); at;) {
      host = at;
      at = at.parentElement?.closest("[data-row-fold-host]") ?? null;
    }
    host?.setAttribute("data-row-fold-probe-host", "");
    el.setAttribute("data-row-fold-probe-at", "");
  });
  await toggle.scrollIntoViewIfNeeded();
  await page.waitForTimeout(settle);

  const idle = await page.evaluate(
    () =>
      new Promise<number[]>((resolve) => {
        const gaps: number[] = [];
        const t0 = performance.now();
        let last = t0;
        const tick = (now: number) => {
          gaps.push(Math.round(now - last));
          last = now;
          if (now - t0 < 600) requestAnimationFrame(tick);
          else resolve(gaps.slice(1));
        };
        requestAnimationFrame(tick);
      }),
  );
  console.log(`idle frame gaps (ms): ${idle.join(" ")}`);
  const viewportHeight = await page.evaluate(() => window.innerHeight);

  async function clickAndTrace(): Promise<Trace> {
    // A merged disclosure shows its chevron (and takes clicks) on hover only.
    // Hovered before the trace starts: hovering may scroll the row into view,
    // which is no motion of the fold.
    await hover.hover();
    await toggle.scrollIntoViewIfNeeded();
    await page.evaluate(
      ({ windowMs }) => {
        const w = window as unknown as { __fold: Trace };
        w.__fold = { frames: [], scrub: [], longTasks: [], at: null };
        const anchor = document.querySelector("[data-row-fold-probe-at]");
        const t0 = performance.now();
        // Catch every tween the click starts, held at its start.
        const animate = Element.prototype.animate;
        const caught: Animation[] = [];
        Element.prototype.animate = function (this: Element, ...args) {
          const anim = animate.apply(this, args);
          const duration = Number(anim.effect?.getTiming().duration ?? 0);
          if (duration >= 100) {
            caught.push(anim);
            // After the caller's own setup (its start time) in this task.
            queueMicrotask(() => anim.pause());
          }
          return anim;
        };
        const lt = new PerformanceObserver((list) => {
          for (const e of list.getEntries())
            w.__fold.longTasks.push([
              Math.round(e.startTime - t0),
              Math.round(e.duration),
            ]);
        });
        lt.observe({ type: "longtask" });
        const opacity = (el: Element | null) => {
          let o = 1;
          for (; el; el = el.parentElement)
            o *= Number(getComputedStyle(el).opacity);
          return Math.round(o * 100) / 100;
        };
        const sample = () => {
          const els = [
            ...(
              document.querySelector("[data-row-fold-probe-host]") ?? document
            ).querySelectorAll<HTMLElement>(
              "[data-tree-id], [data-tree-placeholder], [data-row-fold]",
            ),
          ]
            // A line with no box (a warm closed body under `display: none`)
            // is not drawn.
            .filter((el) => el.getClientRects().length > 0)
            // A fold wrapper around a tree line is that line, sampled once.
            .filter(
              (el) =>
                el.dataset.rowFold === undefined ||
                el.dataset.treeId !== undefined ||
                el.querySelector("[data-tree-id], [data-tree-placeholder]") ===
                  null,
            );
          const lines = els.map((el): [string, number, number] => [
            el.dataset.treeId ??
              (el.dataset.treePlaceholder !== undefined
                ? `placeholder:${el.dataset.treePlaceholder}`
                : `line:${el.dataset.rowFold}`),
            Math.round(el.getBoundingClientRect().top),
            opacity(el),
          ]);
          // One row key may mark several boxes of one run (a grouped list's
          // section header and its body box): each is its own line, the
          // n-th repeat keyed `#n`, never merged into one.
          const seen = new Map<string, number>();
          for (const line of lines) {
            const n = seen.get(line[0]) ?? 0;
            seen.set(line[0], n + 1);
            if (n > 0) line[0] = `${line[0]}#${n}`;
          }
          if (w.__fold.at === null && anchor !== null) {
            const i = els.findLastIndex((el) => el.contains(anchor));
            if (i >= 0) w.__fold.at = lines[i]![0];
          }
          return lines;
        };
        const scrub = () => {
          // A tween its owner cancelled before this tick (a fold superseded
          // by the next) is gone: scrubbing it would bring it back.
          const group = caught.splice(0).filter((a) => a.playState !== "idle");
          if (group.length === 0) return;
          const duration = Math.max(
            ...group.map((a) => Number(a.effect!.getTiming().duration)),
          );
          for (let step = 0; step <= 10; step++) {
            for (const a of group) a.currentTime = (duration * step) / 10;
            w.__fold.scrub.push([Math.round((duration * step) / 10), sample()]);
          }
          for (const a of group) a.finish();
        };
        // The real clock reads what each frame PAINTED: a task posted from
        // the frame's animation-frame callback runs once the frame is drawn.
        // Read inside that callback, it ran before the callbacks registered
        // later in the same frame — the fold's own start, which the toggle's
        // commit registers — and read the commit's pinned first frame, which
        // that start replaces before the frame paints (a group unfolding over
        // a fresh window read one probe row's offset, then the whole run's:
        // a jump no display showed).
        const painted = new MessageChannel();
        painted.port1.onmessage = () => {
          w.__fold.frames.push([Math.round(performance.now() - t0), sample()]);
          scrub();
          if (performance.now() - t0 < windowMs) requestAnimationFrame(tick);
          else {
            painted.port1.close();
            lt.disconnect();
            Element.prototype.animate = animate;
          }
        };
        const tick = () => painted.port2.postMessage(null);
        requestAnimationFrame(tick);
      },
      { windowMs },
    );
    await toggle.click();
    await page.waitForTimeout(windowMs + 300);
    return page.evaluate(() => (window as unknown as { __fold: Trace }).__fold);
  }

  function judge(
    name: string,
    { frames, scrub, longTasks, at: toggled }: Trace,
  ): Verdict {
    let longestGapMs = 0;
    for (let i = 1; i < frames.length; i++)
      longestGapMs = Math.max(longestGapMs, frames[i]![0] - frames[i - 1]![0]);
    const at = (f: Frame) => new Map(f[1].map(([k, y, o]) => [k, { y, o }]));
    const first = at(frames[0]!);
    const last = at(frames.at(-1)!);
    const seen = new Set<string>();
    for (const [, lines] of [...frames, ...scrub])
      for (const [k] of lines) seen.add(k);
    // Lines that appeared or went at some point (a lazy node's placeholder
    // comes and goes): the folding ones.
    const folding = [...seen].filter((k) => !first.has(k) || !last.has(k));
    // The first line on screen, present throughout, that ends elsewhere: the
    // line below the fold. (One pushed off screen is not drawn moving.)
    const onScreen = (y: number) => y >= 0 && y < viewportHeight;
    // Looked for after the toggle's own line: a header pinned above it, or
    // the toggle's own body box, moves for reasons of its own.
    if (toggled === null)
      console.log(
        "  the toggle's line was not found (redrawn?): the line below is looked for from the top",
      );
    const order = [...first.keys()];
    const moved =
      order
        .slice(toggled === null ? 0 : order.indexOf(toggled) + 1)
        .find(
          (k) =>
            last.has(k) &&
            last.get(k)!.y !== first.get(k)!.y &&
            (onScreen(first.get(k)!.y) || onScreen(last.get(k)!.y)),
        ) ?? null;
    const between = (trace: Frame[]) => {
      const opacities = new Set<number>();
      const offsets = new Set<number>();
      const ends =
        moved === null ? [] : [first.get(moved)!.y, last.get(moved)!.y];
      const lo = Math.min(...ends);
      const hi = Math.max(...ends);
      for (const [, lines] of trace)
        for (const [k, y, o] of lines) {
          if (folding.includes(k) && o > 0 && o < 1) opacities.add(o);
          if (k === moved && y > lo && y < hi) offsets.add(y);
        }
      return { opacities: opacities.size, offsets: offsets.size };
    };
    const real = between(frames);
    const tween = between(scrub);
    const series = (trace: Frame[], k: string, field: 1 | 2) =>
      trace
        .map(
          ([t, lines]) =>
            [t, lines.find(([key]) => key === k)?.[field] ?? "-"] as const,
        )
        .filter(
          (f, i, a) => i === 0 || f[1] !== a[i - 1]![1] || f[0] < a[i - 1]![0],
        )
        .map(([t, v]) => `${t}:${v}`)
        .join(" ");
    console.log(`${name}:`);
    console.log(
      `  real clock: ${frames.length} frames, longest gap ${longestGapMs}ms, ${real.opacities} intermediate opacities, ${real.offsets} intermediate offsets; long tasks ${longTasks.map(([t, d]) => `${t}+${d}`).join(" ") || "none"}`,
    );
    console.log(
      `  lines drawn per frame: ${frames
        .map(([t, lines]) => `${t}:${lines.length}`)
        .filter(
          (f, i, a) => i === 0 || f.split(":")[1] !== a[i - 1]!.split(":")[1],
        )
        .join(" ")}`,
    );
    console.log(
      `  tween clock (${scrub.length} scrubbed frames): ${tween.opacities} intermediate opacities, ${tween.offsets} intermediate offsets`,
    );
    for (const k of folding)
      console.log(`    ${k} opacity: ${series(scrub, k, 2)}`);
    if (moved !== null) {
      console.log(`    ${moved} offset: ${series(scrub, moved, 1)}`);
      console.log(
        `    ${moved} offset, real clock: ${series(frames, moved, 1)}`,
      );
    }
    return {
      folding,
      foldingIntermediate: tween.opacities,
      moved,
      movedIntermediate: tween.offsets,
      longestGapMs,
    };
  }

  let one: Verdict;
  let two: Verdict;
  try {
    one = judge("first click", await clickAndTrace());
    await page.waitForTimeout(500);
    two = judge("second click", await clickAndTrace());
    if (out) await page.screenshot({ path: `${out}.png` });
  } finally {
    // Leave the view's config as it was found.
    if (groupBy !== undefined) await setGroupBy(page, "None");
  }
  for (const [name, v] of [
    ["first click", one],
    ["second click", two],
  ] as const) {
    r.ok(`${name}: some line folded`, v.folding.length > 0);
    r.ok(
      `${name}: folding lines fade through the tween`,
      v.foldingIntermediate >= 3,
    );
    r.ok(
      `${name}: the line below slides through the tween`,
      v.moved === null || v.movedIntermediate >= 3,
    );
  }
});
await r.finish();
