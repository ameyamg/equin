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
 * Three exhibits, no account and no writes:
 *  - `mail/thread` (apps/mail/reader): a static five-message thread, the
 *    first folded and long, the rest open, at 1728×963 — the shape of the
 *    two Mail bugs of 2026-12-15 (task-1797360286-y5s26r);
 *  - `row-fold/scroller-folds` (virtual-rows/row-fold): a collapsible
 *    section at the end of a scroller, "Show fewer" below its rows, a flat
 *    list row leaving (Done);
 *  - `image-viewer/grid` (overlay/image-viewer): the viewer's grid of sixty
 *    images, its tile size changed by a ⌘-wheel over a tile — a gesture that
 *    is no press: the tile under the pointer (`actOn`) must not move
 *    (plan task 6, task-1797374178-wrtolm).
 * Each case runs at deviceScaleFactor 2 and 1, on a fresh page.
 *
 * Each frame is read as PAINTED (a task queued from its animation callback,
 * after its after-layout phase and paint), so a scroll owner's correction of
 * a frame counts in that frame. Green at 1x and 2x since the Mail thread is
 * owned and folds stopped compensating the scroll (plan task 5,
 * task-1797374169-4kx109). The same sampler on that build with the owner
 * switched off is red on mail-open-first and show-fewer (see that task's
 * report): it still catches the bugs it was written for.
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
    why: "Samples on-screen positions every frame after real presses in a real browser: frame timing on a loaded host can make it flaky, so it must not gate anything unattended.",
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
  /** The element pressed — or, for a `zoom`, the one the wheel is over. */
  press: string;
  /**
   * `zoom`: no press — Control held, a wheel notch up over `press`
   * (the image grid's tile resize). The watch starts at the first wheel.
   */
  gesture?: "zoom";
  /** What the exhibit's boot waits for, when `press` is drawn only later. */
  marker?: string;
  /** The element watched: the pressed one when absent (a row staying in a leaver's place). */
  watch?: string;
  /** A message opened: the first line of its body must end under its header. */
  bodyIn?: string;
  /** Pressed (and let settle) before the scroll: the state the case starts from. */
  before?: string[];
  /**
   * The press lands on this state, checked before it (else the case would
   * pass on another scenario): the pressed element's `aria-label`, and
   * whether its pin head (`data-pin-head`) is pinned at the scroller's top.
   */
  expect?: { label: string; pinned: boolean };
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
  },
  {
    name: "mail-fold-fourth",
    exhibit: MAIL,
    scroller: "[data-mail-thread]",
    scrollTo: "end",
    press: header("msg-4"),
  },
  {
    // Fold it again: the first message, opened, folded from its pinned
    // header with its body scrolled under it.
    name: "mail-refold-first",
    exhibit: MAIL,
    scroller: "[data-mail-thread]",
    before: [header("msg-1")],
    scrollTo: 300,
    press: header("msg-1"),
    expect: { label: "Fold this message", pinned: true },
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
  {
    name: "image-grid-zoom",
    exhibit: "image-viewer/grid",
    marker: '[aria-label="Grid of every image"]',
    before: ['[aria-label="Grid of every image"]'],
    scroller: ':has(> [aria-label="All images"])',
    scrollTo: 300,
    press: '[data-grid-tile="24"]',
    gesture: "zoom",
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
  /** The pressed element's width before and after (a zoom must resize it). */
  width: { before: number; after: number };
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
 * Control held, one wheel notch up: the image grid's tiles grow about ×1.35.
 * One notch: each notch keeps the tile under the pointer THEN, and once the
 * column count changes that is another tile than the one watched.
 */
const ZOOM_NOTCHES = 1;
const ZOOM_DELTA = -30;

/**
 * Arms the per-frame sampler (it starts at the next pointerdown — or, for a
 * zoom, wheel — the first sample taken in that event itself), presses the
 * visible part of `press` with the mouse (or zooms over it), and returns the
 * samples and the body check.
 */
async function pressAndWatch(page: Page, c: Case): Promise<Outcome> {
  const point = await page.evaluate(
    ({ press, watch, ms, expect, start }) => {
      const w = window as unknown as {
        __scroller: HTMLElement;
        __samples: Sample[] | null;
      };
      const sc = w.__scroller;
      const pressed = document.querySelector<HTMLElement>(press);
      if (!pressed) throw new Error(`no ${press}`);
      if (expect) {
        const label = pressed.getAttribute("aria-label");
        if (label !== expect.label)
          throw new Error(`${press}: "${label}", not "${expect.label}"`);
        const head = pressed.closest("[data-pin-head]");
        const pinned =
          head !== null &&
          getComputedStyle(head).position === "sticky" &&
          Math.abs(
            head.getBoundingClientRect().top - sc.getBoundingClientRect().top,
          ) <= 1 &&
          // Pinned, not merely at the top in the flow: its sticky containing
          // block starts above it (scrolled under it).
          head.parentElement !== null &&
          head.parentElement.getBoundingClientRect().top <
            head.getBoundingClientRect().top - 0.5;
        if (pinned !== expect.pinned)
          throw new Error(
            `${press}: its head is ${pinned ? "" : "not "}pinned at the top`,
          );
      }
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
        start,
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
          // Each frame is read as it was PAINTED: in a task queued from the
          // frame's animation callback, which runs after that frame's
          // after-layout phase (a scroll owner's reconcile, ResizeObserver
          // deliveries), its other animation callbacks and its paint, before
          // the next frame advances any animation. Do not move it back into
          // the animation callback: a read there sees the frame BEFORE a
          // correction made later in the same frame — the scroll owner's
          // (after layout) or the old holdScrollRoom's (a later animation
          // callback) — states never painted. Measured on show-fewer, one
          // run, owner off (the old hold): read in rAF −254 px (2x) / −327 px
          // (1x), painted within 0.5 px; with the owner, −370 px read in rAF.
          // The same after-paint read is red where a bug IS painted:
          // mail-open-first with the owner off, 40 px and the body 1050 px
          // out of view (task-1797374169-4kx109).
          const painted = new MessageChannel();
          let done = false;
          painted.port1.onmessage = () => {
            take();
            if (done) {
              painted.port1.close();
              w.__samples = samples;
            }
          };
          const tick = () => {
            done = performance.now() - t0 >= ms;
            painted.port2.postMessage(null);
            if (!done) requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        },
        { capture: true, once: true },
      );
      return {
        x: r.left + Math.min(r.width / 2, 120),
        y: (top + bottom) / 2,
        width: r.width,
      };
    },
    {
      press: c.press,
      watch: c.watch ?? null,
      ms: WATCH_MS,
      expect: c.expect ?? null,
      start: c.gesture === "zoom" ? "wheel" : "pointerdown",
    },
  );
  await page.mouse.move(point.x, point.y);
  if (c.gesture === "zoom") {
    await page.keyboard.down("Control");
    for (let i = 0; i < ZOOM_NOTCHES; i++) {
      await page.mouse.wheel(0, ZOOM_DELTA);
      await page.waitForTimeout(50);
    }
    await page.keyboard.up("Control");
  } else {
    await page.mouse.down();
    await page.mouse.up();
  }
  await page.waitForFunction(
    () =>
      (window as unknown as { __samples: Sample[] | null }).__samples !== null,
    null,
    { timeout: 5000 },
  );
  const { samples, body, widthAfter } = await page.evaluate(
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
      const after = document.querySelector(press);
      return {
        samples: w.__samples,
        body,
        widthAfter: after ? after.getBoundingClientRect().width : 0,
      };
    },
    { press: c.press, bodyIn: c.bodyIn ?? null },
  );
  return {
    samples,
    body,
    width: { before: point.width, after: widthAfter },
  };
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
        marker: c.marker ?? c.press,
        timeoutMs: 60_000,
        settleMs: 1000,
      });
      for (const sel of c.before ?? []) {
        const at = await page.evaluate((sel) => {
          const el = document.querySelector(sel);
          if (!el) throw new Error(`no ${sel}`);
          const r = el.getBoundingClientRect();
          return {
            x: r.left + Math.min(r.width / 2, 120),
            y: r.top + r.height / 2,
          };
        }, sel);
        await page.mouse.click(at.x, at.y);
        await page.waitForTimeout(800);
      }
      const range = await tagScroller(page, c.scroller);
      const at = await wheelTo(page, c.scrollTo);
      r.note(`${label}: scroll range ${fmt(range)} px, scrolled to ${fmt(at)}`);
      // A scroller at 0 tests nothing: the exhibit no longer has the shape.
      if (at < 1) {
        r.fail(`${label}: the scroller is scrolled`, `scrollTop ${fmt(at)}`);
        continue;
      }
      const { samples, body, width } = await pressAndWatch(page, c);
      // A zoom that resized nothing tests nothing.
      if (c.gesture === "zoom")
        r.ok(
          `${label}: the zoom resized the tile`,
          width.after > width.before + 10,
          `${fmt(width.before)} → ${fmt(width.after)} px wide`,
        );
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
      const detail = `moved in ${moved}/${samples.length} frames, worst ${fmt(worst)} px`;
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
