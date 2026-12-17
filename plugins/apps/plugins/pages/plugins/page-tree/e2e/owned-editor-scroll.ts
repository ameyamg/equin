/**
 * The Pages editor in an owned scroller (the page pane is `PaneChrome
 * ownScroll` since task 11 stage 2b): the editor's own scroll writes are the
 * reader's or announced navigations, so the owner never undoes them, and
 * nothing the reader works on moves. On the `pages/long-page` exhibit (a
 * fixture page in memory: no writes), every check read on PAINTED frames
 * (after-layout's painted-frame watch), at deviceScaleFactor 2 and 1:
 *
 *  1. typing mid-page, then Enter and more typing: the typed line's row
 *     stays where it was on every frame;
 *  2. typing at the page's end, Enter after Enter: the caret's line is on
 *     screen on every frame once the browser has revealed it, and the
 *     offset only grows (the caret's scroll is the reader's, never put back);
 *  3. a block dragged by its handle past the bottom edge and held there:
 *     the page scrolls under it (the drag's autoscroll is the reader's),
 *     never back;
 *  4. Ctrl+F at the top for a line near the end: the find reveal (an
 *     announced navigation) brings it on screen and it stays there.
 *
 * Folds and the reload are `dom/auto-scroll/e2e/anchor-invariant.ts`'s
 * `editor-*` cases, on the same exhibit.
 *
 *   ./equin run plugins/apps/plugins/pages/plugins/page-tree/e2e/owned-editor-scroll.ts [--dpr 2]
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
import {
  installPaintedFramesOnPage,
  type PaintedFramesWindow,
} from "@plugins/primitives/plugins/dom/plugins/after-layout/e2e";

export const e2e = {
  kind: "test",
  target: "build",
  writes: false,
  run: {
    manual: ["timing"],
    why: "Samples on-screen positions every painted frame while typing and dragging in a real browser: frame timing on a loaded host can make it flaky, so it must not gate anything unattended.",
  },
} satisfies E2eScript;

const VIEWPORT = { width: 1200, height: 900 };
const SCROLLER = "[data-page-scroller]";
const LINE = `${SCROLLER} [data-block-text]`;
const HANDLE = `${SCROLLER} button[aria-label="Reorder or open block actions"]`;

interface Frame {
  scrollTop: number;
  /** The watched row's top on screen (null: none watched, or gone). */
  rowTop: number | null;
  /** The focused block row's bottom on screen, or null. */
  caretBottom: number | null;
  /** The scroller's bottom on screen. */
  viewBottom: number;
}

/** Arms a painted-frame watch; `collect` stops it and returns the frames. */
async function watch(page: Page, rowSel: string | null): Promise<void> {
  await page.evaluate(
    ({ sel, rowSel }) => {
      const w = window as unknown as PaintedFramesWindow & {
        __frames: Frame[];
        __stop: () => void;
      };
      const sc = document.querySelector<HTMLElement>(sel)!;
      const row = rowSel ? document.querySelector<HTMLElement>(rowSel) : null;
      w.__frames = [];
      w.__stop = w.__equinPaintedFrames.watch(
        () => {
          const focused = document.activeElement?.closest("[data-block-id]");
          return {
            scrollTop: sc.scrollTop,
            rowTop: row?.isConnected ? row.getBoundingClientRect().top : null,
            caretBottom: focused
              ? focused.getBoundingClientRect().bottom
              : null,
            viewBottom: sc.getBoundingClientRect().bottom,
          };
        },
        (f) => {
          w.__frames.push(f);
        },
      );
    },
    { sel: SCROLLER, rowSel },
  );
}

async function collect(page: Page): Promise<Frame[]> {
  return page.evaluate(() => {
    const w = window as unknown as { __frames: Frame[]; __stop: () => void };
    w.__stop();
    return w.__frames;
  });
}

/** Wheels the scroller (reader input) to `to` px, or its end. */
async function wheelTo(page: Page, to: number | "end"): Promise<number> {
  const c = await page.evaluate((sel) => {
    const r = document.querySelector(sel)!.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, SCROLLER);
  await page.mouse.move(c.x, c.y);
  if (to === "end")
    for (let i = 0; i < 6; i++) {
      await page.mouse.wheel(0, 20_000);
      await page.waitForTimeout(300);
    }
  else
    for (let left = to; left > 0; left -= 300) {
      await page.mouse.wheel(0, Math.min(300, left));
      await page.waitForTimeout(50);
    }
  await page.waitForTimeout(600);
  return page.evaluate(
    (sel) => document.querySelector<HTMLElement>(sel)!.scrollTop,
    SCROLLER,
  );
}

/**
 * Tags the first text line whose top is at least `below` px under the
 * scroller's top (or, with `last`, the page's last line) as
 * `[data-e2e-line]` — its block row as `[data-e2e-row]` — and returns the
 * point at the end of its first visual line.
 */
async function tagLine(
  page: Page,
  pick: { below: number } | "last",
): Promise<{ x: number; y: number }> {
  return page.evaluate(
    ({ lineSel, pick }) => {
      for (const el of document.querySelectorAll("[data-e2e-line]"))
        el.removeAttribute("data-e2e-line");
      for (const el of document.querySelectorAll("[data-e2e-row]"))
        el.removeAttribute("data-e2e-row");
      const lines = [...document.querySelectorAll<HTMLElement>(lineSel)];
      const sc = lines[0]!.closest("[data-page-scroller]")!;
      const top = sc.getBoundingClientRect().top;
      const line =
        pick === "last"
          ? lines.at(-1)
          : lines.find(
              (l) =>
                l.getBoundingClientRect().top >= top + pick.below &&
                (l.textContent ?? "").length > 40,
            );
      if (!line) throw new Error("no line to type in");
      line.setAttribute("data-e2e-line", "");
      line.closest("[data-block-id]")!.setAttribute("data-e2e-row", "");
      const first = line.getClientRects()[0]!;
      return { x: first.right - 4, y: first.top + first.height / 2 };
    },
    { lineSel: LINE, pick },
  );
}

const fmt = (n: number) => (Math.round(n * 10) / 10).toString();

const r = report("pages — the editor in an owned scroller");
const dprs = arg("dpr") === undefined ? [2, 1] : [Number(arg("dpr"))];

await withBrowser(async (h) => {
  for (const dpr of dprs) {
    const tol = 1 / dpr;
    const { page } = await h.session({
      viewport: VIEWPORT,
      deviceScaleFactor: dpr,
    });
    await installPaintedFramesOnPage(page);
    const at = (s: string) => `${s} @${dpr}x`;
    const open = () =>
      boot(page, pathUrl("/debug/exhibit-stage/pages/long-page"), {
        marker: LINE,
        timeoutMs: 60_000,
        settleMs: 1000,
      });

    // 1. Typing mid-page, Enter, typing: the typed line's row stays.
    await open();
    const mid = await wheelTo(page, 1500);
    const point = await tagLine(page, { below: 250 });
    await page.mouse.click(point.x, point.y);
    await page.keyboard.press("End");
    await page.waitForTimeout(300);
    await watch(page, "[data-e2e-row]");
    await page.keyboard.type(" typed mid-page, word by word", { delay: 30 });
    await page.keyboard.press("Enter");
    await page.keyboard.type("a line made by Enter", { delay: 30 });
    await page.waitForTimeout(600);
    {
      const frames = await collect(page);
      const base = frames[0]!.rowTop!;
      const moved = frames.filter(
        (f) => f.rowTop === null || Math.abs(f.rowTop - base) > tol,
      );
      r.ok(
        at("1. typing mid-page and Enter: the typed line stays on every frame"),
        frames.length > 0 && moved.length === 0 && mid > 1,
        `scrolled to ${fmt(mid)}; ${moved.length}/${frames.length} frames moved${moved.length ? `: tops ${moved.map((f) => fmt(f.rowTop ?? NaN)).join(", ")}` : ""}`,
      );
    }

    // 2. Typing at the end, Enter after Enter: the caret stays on screen and
    // the offset is never put back.
    await open();
    await wheelTo(page, "end");
    const last = await tagLine(page, "last");
    await page.mouse.click(last.x, last.y);
    await page.keyboard.press("End");
    await page.waitForTimeout(300);
    const before = await page.evaluate(
      (sel) => document.querySelector<HTMLElement>(sel)!.scrollTop,
      SCROLLER,
    );
    await watch(page, null);
    for (let i = 0; i < 16; i++) {
      await page.keyboard.press("Enter");
      await page.keyboard.type(`end line ${i + 1}`, { delay: 20 });
    }
    await page.waitForTimeout(600);
    {
      const frames = await collect(page);
      const back = frames.filter(
        (f, i) => i > 0 && f.scrollTop < frames[i - 1]!.scrollTop - tol,
      );
      const end = frames.at(-1)!;
      // The caret's line may sit below the edge for the frame that made it
      // (the browser reveals it in the next); never two frames running.
      let hidden = 0;
      let run = 0;
      for (const f of frames) {
        const off =
          f.caretBottom !== null && f.caretBottom > f.viewBottom + tol;
        run = off ? run + 1 : 0;
        hidden = Math.max(hidden, run);
      }
      r.ok(
        at(
          "2. typing at the end: the page follows the caret and is never put back",
        ),
        frames.length > 0 &&
          back.length === 0 &&
          end.scrollTop > before + 100 &&
          hidden <= 1 &&
          end.caretBottom !== null &&
          end.caretBottom <= end.viewBottom + tol,
        `scrollTop ${fmt(before)} → ${fmt(end.scrollTop)}; ${back.length}/${frames.length} frames moved back; caret below the edge for at most ${hidden} frame(s) running; last caret bottom ${fmt(end.caretBottom ?? NaN)} / viewport ${fmt(end.viewBottom)}`,
      );
    }

    // 3. A block dragged past the bottom edge and held: the page scrolls
    // under the drag, never back.
    await open();
    await wheelTo(page, 600);
    const grip = await page.evaluate(
      ({ handle, sel }) => {
        const sc = document.querySelector(sel)!.getBoundingClientRect();
        const row = [...document.querySelectorAll(`${sel} [data-block-id]`)]
          .map((el) => el.getBoundingClientRect())
          .find((b) => b.top > sc.top + 150 && b.height > 0)!;
        return {
          y: row.top + 12,
          view: { top: sc.top, bottom: sc.bottom, x: sc.left + sc.width / 2 },
          handle,
        };
      },
      { handle: HANDLE, sel: SCROLLER },
    );
    // The handle is revealed on the row's hover: hover the row, then find it.
    await page.mouse.move(grip.view.x, grip.y);
    await page.waitForTimeout(200);
    const handleBox = await page.evaluate((handle) => {
      const visible = [...document.querySelectorAll<HTMLElement>(handle)].find(
        (b) => getComputedStyle(b).opacity !== "0",
      );
      if (!visible) throw new Error("no drag handle revealed");
      const b = visible.getBoundingClientRect();
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    }, HANDLE);
    const startTop = await page.evaluate(
      (sel) => document.querySelector<HTMLElement>(sel)!.scrollTop,
      SCROLLER,
    );
    await page.mouse.move(handleBox.x, handleBox.y);
    await page.mouse.down();
    await page.mouse.move(handleBox.x, handleBox.y + 20, { steps: 4 });
    await watch(page, null);
    await page.mouse.move(handleBox.x, grip.view.bottom - 6, { steps: 12 });
    await page.waitForTimeout(1500);
    {
      const frames = await collect(page);
      await page.keyboard.press("Escape");
      await page.mouse.up();
      const back = frames.filter(
        (f, i) => i > 0 && f.scrollTop < frames[i - 1]!.scrollTop - tol,
      );
      const end = frames.at(-1)!.scrollTop;
      r.ok(
        at(
          "3. a block dragged past the bottom edge: the page scrolls under it, never back",
        ),
        frames.length > 0 && back.length === 0 && end > startTop + 100,
        `scrollTop ${fmt(startTop)} → ${fmt(end)}; ${back.length}/${frames.length} frames moved back`,
      );
    }

    // 4. Ctrl+F for a line near the end: revealed, and it stays.
    await open();
    await page.mouse.click(VIEWPORT.width / 2, 200);
    await page.keyboard.press("ControlOrMeta+f");
    await page.waitForTimeout(300);
    await page.keyboard.type("needle-line", { delay: 20 });
    await page.waitForTimeout(1500);
    await watch(page, null);
    await page.waitForTimeout(600);
    {
      const frames = await collect(page);
      const still = frames.every(
        (f) => Math.abs(f.scrollTop - frames[0]!.scrollTop) <= tol,
      );
      const match = await page.evaluate((sel) => {
        const sc = document.querySelector(sel)!.getBoundingClientRect();
        const line = [
          ...document.querySelectorAll(`${sel} [data-block-text]`),
        ].find((l) => (l.textContent ?? "").includes("needle-line"));
        if (!line) return null;
        const b = line.getBoundingClientRect();
        return { top: b.top, bottom: b.bottom, view: [sc.top, sc.bottom] };
      }, SCROLLER);
      r.ok(
        at("4. Ctrl+F: the match is revealed and stays on screen"),
        match !== null &&
          match.top >= match.view[0]! &&
          match.bottom <= match.view[1]! &&
          frames[0]!.scrollTop > 100 &&
          still,
        match === null
          ? "no match line"
          : `match at ${fmt(match.top)}–${fmt(match.bottom)} in ${match.view.map(fmt).join("–")}; scrollTop ${fmt(frames[0]!.scrollTop)}, ${still ? "still" : "moving"} for ${frames.length} frames`,
      );
    }
  }
});

await r.finish();
