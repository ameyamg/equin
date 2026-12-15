/**
 * The scroll invariant, in a real layout: **what the reader pressed does not
 * move.** Scroll a pane, press a fold trigger (a message header, a section
 * header, Show fewer, a row's Done) with real mouse input, then sample the
 * pressed element's on-screen top every frame for 500 ms: it must stay
 * within one device pixel of where it was pressed. A pressed element that
 * leaves (a Done row) is replaced by the row before it, which must stay.
 * Opening a message must also leave the start of its body under its header,
 * on screen.
 *
 * Two exhibits, no account and no writes:
 *  - `mail/thread` (apps/mail/reader): a static five-message thread, the
 *    first folded and long, the rest open, at 1728×963 — the shape of the
 *    two Mail bugs of 2026-12-15 (task-1797360286-y5s26r);
 *  - `row-fold/scroller-folds` (virtual-rows/row-fold): a collapsible
 *    section at the end of a scroller, "Show fewer" below its rows, a flat
 *    list row leaving (Done).
 * Each case runs at deviceScaleFactor 2 and 1, on a fresh page.
 *
 * EXPECTED RED until the single scroll owner lands (plan task 5,
 * research/2026-12-15-global-single-scroll-owner.md). Red on main
 * 2026-12-16: opening the first message of a scrolled thread (bug 2: its
 * header steps 8 px then pins, the body's start ends under the header) and
 * Show fewer at a scroller's end (the button jumps up to 250 px for ~5
 * frames while the hold chases it). So it gates nothing yet: `run` is
 * manual. Make it `auto` once it is green.
 *
 * A header pressed while partly above its scroller may come down ONCE to
 * where it pins (an opened message's header is sticky), then hold.
 *
 * On failure each case prints the pressed element's displacement per frame
 * (px, from the pointerdown) and the scroller's scrollTop per frame.
 *
 *   ./equin run plugins/primitives/plugins/dom/plugins/auto-scroll/e2e/anchor-invariant.ts \
 *     [--dpr 2] [--only mail-open-first] [--out "$EQUIN_SCRATCH/anchor"]
 *
 * `--dpr` runs one ratio only; `--only` one case (its name, as printed);
 * `--out` writes a screenshot of each case after its 500 ms.
 */
import type { Page } from "playwright";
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
    why: "Samples on-screen positions every frame after real presses, and is expected red on main until the scroll owner lands (plan task 5), so it must not gate anything yet.",
  },
} satisfies E2eScript;

const VIEWPORT = { width: 1728, height: 963 };
/** How long after the press the pressed element is watched. */
const WATCH_MS = 500;
/** How far under the scroller's top a pinned header's top may sit (its own inset). */
const PIN_SLACK = 24;

interface Case {
  name: string;
  /** Exhibit id, opened on its stage at the viewport's width. */
  exhibit: string;
  /** The element the scroller is found in (itself, or its first scrolling descendant). */
  scroller: string;
  /** Where the scroller is put before the press: its end, or this many px down. */
  scrollTo: "end" | number;
  /** The element pressed. */
  press: string;
  /** The element watched: the pressed one when absent (a row staying in a leaver's place). */
  watch?: string;
  /** A message opened: the first line of its body must end under its header. */
  bodyIn?: string;
  /** Fails today, and why (printed, never a pass). */
  knownRed?: string;
}

const MAIL = "mail/thread";
const STAGE = "row-fold/scroller-folds";
const header = (id: string) =>
  `[data-mail-message="${id}"] [aria-label$="this message"]`;

const CASES: Case[] = [
  {
    name: "mail-open-first",
    exhibit: MAIL,
    scroller: "[data-mail-thread]",
    scrollTo: "end",
    press: header("msg-1"),
    bodyIn: '[data-mail-message="msg-1"]',
    knownRed:
      "bug 2: the fold clock takes the shrink hold on a growing message",
  },
  {
    name: "mail-fold-fourth",
    exhibit: MAIL,
    scroller: "[data-mail-thread]",
    scrollTo: "end",
    press: header("msg-4"),
  },
  {
    name: "mail-fold-third-mid",
    exhibit: MAIL,
    scroller: "[data-mail-thread]",
    scrollTo: 40,
    press: header("msg-3"),
  },
  {
    name: "section-end",
    exhibit: STAGE,
    scroller: '[data-stage="section-end"]',
    scrollTo: "end",
    press: '[data-press="section-end"]',
  },
  {
    name: "show-fewer",
    exhibit: STAGE,
    scroller: '[data-stage="show-fewer"]',
    scrollTo: "end",
    press: '[data-press="show-fewer"]',
    knownRed:
      "the content above the button shrinks; the hold corrects the clamp a frame late",
  },
  {
    name: "done-at-end",
    exhibit: STAGE,
    scroller: '[data-stage="done"]',
    scrollTo: "end",
    press: '[data-press="done:task-39"]',
    watch: '[data-row-key="task-38"]',
  },
  {
    name: "done-mid",
    exhibit: STAGE,
    scroller: '[data-stage="done"]',
    scrollTo: 300,
    press: '[data-press="done:task-20"]',
    watch: '[data-row-key="task-19"]',
  },
];

interface Sample {
  /** ms since the pointerdown. */
  t: number;
  /** The watched element's top, CSS px; null once it left the document. */
  top: number | null;
  scrollTop: number;
  /** The scroller's top on screen. */
  viewTop: number;
}

interface Outcome {
  samples: Sample[];
  /** The opened body's first line top and the header's bottom, after the watch. */
  body: {
    lineTop: number;
    headerBottom: number;
    viewportBottom: number;
  } | null;
}

/** Finds and tags the case's scroller; returns its scroll range. */
async function tagScroller(page: Page, root: string): Promise<number> {
  return page.evaluate((root) => {
    const base = document.querySelector<HTMLElement>(root);
    if (!base) throw new Error(`no ${root}`);
    const scrolls = (el: HTMLElement) =>
      /(auto|scroll)/.test(getComputedStyle(el).overflowY);
    const found = scrolls(base)
      ? base
      : [...base.querySelectorAll<HTMLElement>("*")].find(scrolls);
    if (!found) throw new Error(`no scroller in ${root}`);
    (window as unknown as { __scroller: HTMLElement }).__scroller = found;
    return found.scrollHeight - found.clientHeight;
  }, root);
}

/** Scrolls with the wheel (reader input), over the scroller's centre. */
async function wheelTo(page: Page, to: "end" | number): Promise<number> {
  const box = await page.evaluate(() => {
    const r = (
      window as unknown as { __scroller: HTMLElement }
    ).__scroller.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.move(box.x, box.y);
  if (to === "end") {
    await page.mouse.wheel(0, 20_000);
  } else {
    await page.mouse.wheel(0, to);
  }
  await page.waitForTimeout(600);
  return page.evaluate(
    () =>
      (window as unknown as { __scroller: HTMLElement }).__scroller.scrollTop,
  );
}

/**
 * Arms the per-frame sampler (it starts at the next pointerdown, the first
 * sample taken in the pointerdown itself), presses the visible part of
 * `press` with the mouse, and returns the samples and the body check.
 */
async function pressAndWatch(page: Page, c: Case): Promise<Outcome> {
  const point = await page.evaluate(
    ({ press, watch, ms }) => {
      const w = window as unknown as {
        __scroller: HTMLElement;
        __samples: Sample[] | null;
      };
      const sc = w.__scroller;
      const pressed = document.querySelector<HTMLElement>(press);
      if (!pressed) throw new Error(`no ${press}`);
      const watched = watch
        ? document.querySelector<HTMLElement>(watch)
        : pressed;
      if (!watched) throw new Error(`no ${watch}`);
      // The press lands on the part of the element the scroller shows.
      const r = pressed.getBoundingClientRect();
      const v = sc.getBoundingClientRect();
      const top = Math.max(r.top, v.top);
      const bottom = Math.min(r.bottom, v.bottom);
      if (bottom - top < 4) throw new Error(`${press} is not on screen`);
      w.__samples = null;
      const samples: Sample[] = [];
      addEventListener(
        "pointerdown",
        () => {
          const t0 = performance.now();
          const take = () =>
            samples.push({
              t: Math.round(performance.now() - t0),
              top: watched.isConnected
                ? watched.getBoundingClientRect().top
                : null,
              scrollTop: sc.scrollTop,
              viewTop: sc.getBoundingClientRect().top,
            });
          take();
          const tick = () => {
            take();
            if (performance.now() - t0 < ms) requestAnimationFrame(tick);
            else w.__samples = samples;
          };
          requestAnimationFrame(tick);
        },
        { capture: true, once: true },
      );
      return { x: r.left + Math.min(r.width / 2, 120), y: (top + bottom) / 2 };
    },
    { press: c.press, watch: c.watch ?? null, ms: WATCH_MS },
  );
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForFunction(
    () =>
      (window as unknown as { __samples: Sample[] | null }).__samples !== null,
    null,
    { timeout: 5000 },
  );
  return page.evaluate(
    ({ press, bodyIn }) => {
      const w = window as unknown as {
        __scroller: HTMLElement;
        __samples: Sample[];
      };
      let body: Outcome["body"] = null;
      if (bodyIn) {
        const msg = document.querySelector(bodyIn);
        if (!msg) throw new Error(`no ${bodyIn}`);
        // The body's text: the one long text node (the folded preview is
        // one line of it).
        const walk = document.createTreeWalker(msg, NodeFilter.SHOW_TEXT);
        let text: Text | null = null;
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
          if ((n.textContent ?? "").length > 500) text = n as Text;
        }
        if (!text) throw new Error(`no body text in ${bodyIn}`);
        const range = document.createRange();
        range.setStart(text, 0);
        range.setEnd(text, 1);
        const head = document.querySelector(press);
        if (!head) throw new Error(`no ${press} after the press`);
        body = {
          lineTop: range.getBoundingClientRect().top,
          headerBottom: head.getBoundingClientRect().bottom,
          viewportBottom: w.__scroller.getBoundingClientRect().bottom,
        };
      }
      return { samples: w.__samples, body };
    },
    { press: c.press, bodyIn: c.bodyIn ?? null },
  );
}

const fmt = (n: number) => (Math.round(n * 10) / 10).toString();

const r = report("auto-scroll — a pressed element does not move");
const dprs = arg("dpr") === undefined ? [2, 1] : [Number(arg("dpr"))];
const only = arg("only");
const out = arg("out");
const cases = only === undefined ? CASES : CASES.filter((c) => c.name === only);
if (cases.length === 0) throw new Error(`no case named "${only}"`);

await withBrowser(async (h) => {
  for (const dpr of dprs) {
    const { page } = await h.session({
      viewport: VIEWPORT,
      deviceScaleFactor: dpr,
    });
    const tolerance = 1 / dpr;
    for (const c of cases) {
      const label = `${c.name} @${dpr}x`;
      await boot(page, pathUrl(`/debug/exhibit-stage/${c.exhibit}`), {
        marker: c.press,
        timeoutMs: 60_000,
        settleMs: 1000,
      });
      const range = await tagScroller(page, c.scroller);
      const at = await wheelTo(page, c.scrollTo);
      r.note(`${label}: scroll range ${fmt(range)} px, scrolled to ${fmt(at)}`);
      // A scroller at 0 tests nothing: the exhibit no longer has the shape.
      if (at < 1) {
        r.fail(`${label}: the scroller is scrolled`, `scrollTop ${fmt(at)}`);
        continue;
      }
      const { samples, body } = await pressAndWatch(page, c);
      if (out !== undefined) {
        await page.screenshot({ path: `${out}-${c.name}-${dpr}x.png` });
      }
      const base = samples[0]!.top!;
      // Once the watched element left, the case has nothing left to watch.
      const deltas = samples.map((s) => (s.top === null ? 0 : s.top - base));
      const worst = deltas.reduce((m, d) =>
        Math.abs(d) > Math.abs(m) ? d : m,
      );
      // Pressed while partly above the scroller's top, a header that pins
      // (an opened message's) comes down to its pinned place: allowed once —
      // a single step down to at most PIN_SLACK px under the scroller's top,
      // then held. Any other motion counts.
      const clipped = base < samples[0]!.viewTop;
      const settled = deltas.at(-1)!;
      const pinStep =
        clipped &&
        settled > 0 &&
        base + settled <= samples[0]!.viewTop + PIN_SLACK;
      const moved = deltas.filter(
        (d) =>
          Math.abs(d) > tolerance &&
          !(pinStep && Math.abs(d - settled) <= tolerance),
      ).length;
      const detail =
        `moved in ${moved}/${samples.length} frames, worst ${fmt(worst)} px` +
        (c.knownRed ? ` (known red: ${c.knownRed})` : "");
      r.ok(
        `${label}: the pressed element stays within ${fmt(tolerance)} px for ${WATCH_MS} ms`,
        moved === 0,
        detail,
      );
      if (moved > 0) {
        r.note(`  displacement per frame (px): ${deltas.map(fmt).join(", ")}`);
        r.note(
          `  scrollTop per frame: ${samples.map((s) => fmt(s.scrollTop)).join(", ")}`,
        );
      }
      if (body !== null) {
        r.ok(
          `${label}: the opened body starts under its header, on screen`,
          body.lineTop >= body.headerBottom - tolerance &&
            body.lineTop < body.viewportBottom,
          `first line at ${fmt(body.lineTop)}, header bottom ${fmt(body.headerBottom)}, pane bottom ${fmt(body.viewportBottom)}`,
        );
      }
    }
    await page.close();
  }
});

await r.finish();
