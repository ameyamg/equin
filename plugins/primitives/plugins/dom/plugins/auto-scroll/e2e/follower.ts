/**
 * The stick-to-bottom follower, in a real layout, on css/scroll's follower
 * exhibits: rows stream in at the end while the last row grows — in bursts
 * (`scroll/follower`, a step every 80 ms) and on every animation frame
 * (`scroll/follower-frames`).
 * Each step is checked on PAINTED frames (a task queued from the frame's
 * animation callback — see `anchor-invariant.ts`: a read inside the
 * animation callback sees states never painted). That task is not always
 * the first after the paint: React's commit (a scheduler task) or the
 * stream's timer can run before it, and the read then forces a layout of
 * content never painted — 25 px "short" for one frame, the owner's
 * correction still to come in the next step (traced, task-1797403812-hux9fg).
 * So each frame is also read at the end of its rendering step (a
 * ResizeObserver delivery after the app's own, so the owner's write is in;
 * observing the scroller's children too, so a later delivery round of the
 * same step that resizes content reads again), and that read stands when
 * the DOM changed after it.
 *
 *  1. following: every painted frame for 1 s is at the end;
 *  2. a press on a row while following changes nothing: still at the end;
 *  3. the reader's wheel up parks it: for 1 s of streaming the offset and the
 *     first row on screen stay where the wheel left them, and the jump
 *     button shows;
 *  4. a press on a row while parked changes nothing either;
 *  5. jump to bottom follows again (at the end for 1 s);
 *  6. parked, then a reload: it reopens parked at the saved offset (held as
 *     the stream re-grows the content), not at the end;
 *  7. following, then a reload: it reopens following at the end.
 *
 *   ./equin run plugins/primitives/plugins/dom/plugins/auto-scroll/e2e/follower.ts [--dpr 2]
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
    why: "Samples on-screen positions every painted frame while content streams in a real browser: frame timing on a loaded host can make it flaky, so it must not gate anything unattended.",
  },
} satisfies E2eScript;

const VIEWPORT = { width: 900, height: 700 };
const SCROLLER = "[data-follower]";
const JUMP = 'button[aria-label="Jump to bottom"]';

interface Frame {
  scrollTop: number;
  /** How far the content's end is below the viewport's bottom. */
  distance: number;
  /** The watched row's top on screen, or null (none watched, or gone). */
  rowTop: number | null;
  /** Read at the end of its rendering step (see the header), not after paint. */
  atStep: boolean;
}

/** How many frames were read from their rendering step (see the header). */
let readAtStep = 0;

/** Every painted frame for `ms`, watching `rowKey`'s top when given. */
async function painted(
  page: Page,
  ms: number,
  rowKey: string | null = null,
): Promise<Frame[]> {
  return page
    .evaluate(
      ({ sel, ms, rowKey }) =>
        new Promise<{ frames: Frame[]; atStep: number }>((resolve) => {
          const frames: Frame[] = [];
          let atStep = 0;
          const t0 = performance.now();
          const read = (): Frame | null => {
            const sc = document.querySelector<HTMLElement>(sel);
            if (!sc) return null;
            const row =
              rowKey === null
                ? null
                : sc.querySelector(`[data-row-key="${rowKey}"]`);
            return {
              scrollTop: sc.scrollTop,
              distance: sc.scrollHeight - sc.scrollTop - sc.clientHeight,
              rowTop: row ? row.getBoundingClientRect().top : null,
              atStep: false,
            };
          };
          // The step's read: the browser's own ResizeObserver (the app wraps
          // the global one, and observing through it would arm the app's
          // after-layout phase every frame), created after every app
          // observer so its callback runs after theirs in the delivery.
          const proto: unknown = Object.getPrototypeOf(ResizeObserver);
          const Native =
            typeof proto === "function" &&
            (proto as { prototype?: unknown }).prototype instanceof Object &&
            "observe" in (proto as typeof ResizeObserver).prototype
              ? (proto as typeof ResizeObserver)
              : ResizeObserver;
          const root = document.documentElement;
          let step: Frame | null = null;
          let changed = false;
          const ro = new Native(() => {
            step = read();
            changed = false;
          });
          // Any DOM change after the step's read: what the message task
          // would read was not painted.
          const mo = new MutationObserver(() => {
            changed = true;
          });
          mo.observe(document, {
            subtree: true,
            childList: true,
            attributes: true,
            characterData: true,
          });
          const channel = new MessageChannel();
          channel.port1.onmessage = () => {
            const late = changed && step !== null;
            const frame = late && step ? { ...step, atStep: true } : read();
            if (late) atStep++;
            if (frame) frames.push(frame);
            if (performance.now() - t0 >= ms) {
              channel.port1.close();
              ro.disconnect();
              mo.disconnect();
              resolve({ frames, atStep });
            } else requestAnimationFrame(tick);
          };
          const tick = () => {
            // Observed afresh: delivered in this frame's rendering step.
            step = null;
            ro.disconnect();
            ro.observe(root);
            const sc = document.querySelector<HTMLElement>(sel);
            if (sc) for (const child of sc.children) ro.observe(child);
            channel.port2.postMessage(null);
          };
          requestAnimationFrame(tick);
        }),
      { sel: SCROLLER, ms, rowKey },
    )
    .then(({ frames, atStep }) => {
      readAtStep += atStep;
      return frames;
    });
}

/** The first row whose top is on screen. */
async function firstRowOnScreen(page: Page): Promise<string> {
  return page.evaluate((sel) => {
    const sc = document.querySelector<HTMLElement>(sel)!;
    const top = sc.getBoundingClientRect().top;
    const row = [...sc.querySelectorAll("[data-row-key]")].find(
      (r) => r.getBoundingClientRect().top >= top,
    );
    if (!row) throw new Error("no row on screen");
    return row.getAttribute("data-row-key")!;
  }, SCROLLER);
}

async function centre(
  page: Page,
  sel: string,
): Promise<{ x: number; y: number }> {
  return page.evaluate((sel) => {
    const r = document.querySelector(sel)!.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, sel);
}

const fmt = (n: number) => (Math.round(n * 10) / 10).toString();
/** How many of a check's frames were read at their rendering step. */
const stepReads = (frames: Frame[]) => {
  const n = frames.filter((f) => f.atStep).length;
  return n === 0 ? "" : ` (${n} read at their rendering step)`;
};
const atEnd = (f: Frame, tol: number) => f.distance <= 1 + tol;

const r = report("auto-scroll — the stick-to-bottom follower");
const dprs = arg("dpr") === undefined ? [2, 1] : [Number(arg("dpr"))];
const STREAMS = [
  { pace: "bursts", exhibit: "scroll/follower" },
  { pace: "frames", exhibit: "scroll/follower-frames" },
] as const;

await withBrowser(async (h) => {
  for (const dpr of dprs)
    for (const { pace, exhibit } of STREAMS) {
      const tol = 1 / dpr;
      const { page } = await h.session({
        viewport: VIEWPORT,
        deviceScaleFactor: dpr,
      });
      const at = (s: string) => `${s} @${dpr}x, ${pace}`;
      const open = () =>
        boot(page, pathUrl(`/debug/exhibit-stage/${exhibit}`), {
          marker: SCROLLER,
          timeoutMs: 60_000,
          settleMs: 1000,
        });
      const following = async (label: string) => {
        const frames = await painted(page, 1000);
        const off = frames.filter((f) => !atEnd(f, tol));
        r.ok(
          at(label),
          frames.length > 0 && off.length === 0,
          `${off.length}/${frames.length} painted frames short of the end${off.length ? `; distances ${off.map((f) => fmt(f.distance)).join(", ")}` : ""}${stepReads(frames)}`,
        );
      };
      const parkedStill = async (label: string) => {
        const key = await firstRowOnScreen(page);
        const frames = await painted(page, 1000, key);
        const base = frames[0]!;
        const moved = frames.filter(
          (f) =>
            f.rowTop === null ||
            Math.abs(f.rowTop - base.rowTop!) > tol ||
            Math.abs(f.scrollTop - base.scrollTop) > tol,
        );
        r.ok(
          at(label),
          moved.length === 0 && !atEnd(frames.at(-1)!, tol),
          `${moved.length}/${frames.length} frames moved; ${key} at ${fmt(base.rowTop ?? NaN)}, scrollTop ${fmt(base.scrollTop)}, end ${fmt(frames.at(-1)!.distance)} px below${stepReads(frames)}`,
        );
        r.ok(
          at(`${label}: the jump button shows`),
          (await page.locator(JUMP).count()) === 1,
        );
        return base.scrollTop;
      };
      const wheelUp = async (by: number) => {
        const c = await centre(page, SCROLLER);
        await page.mouse.move(c.x, c.y);
        await page.mouse.wheel(0, -by);
        await page.waitForTimeout(600);
      };
      const pressRow = async () => {
        const key = await firstRowOnScreen(page);
        const c = await centre(page, `[data-row-key="${key}"]`);
        await page.mouse.click(c.x, c.y);
      };

      await open();
      await following(
        "1. following while it streams: every painted frame at the end",
      );
      await pressRow();
      await following("2. a press on a row while following changes nothing");
      await wheelUp(300);
      await parkedStill(
        "3. the wheel up parks it: offset and row still while rows stream in",
      );
      await pressRow();
      await parkedStill("4. a press on a row while parked changes nothing");
      const jump = await centre(page, JUMP);
      await page.mouse.click(jump.x, jump.y);
      await page.waitForTimeout(100);
      await following("5. jump to bottom follows again");

      // 6. Parked, reloaded: it reopens parked where the reader left it.
      await wheelUp(400);
      const saved = await page.evaluate(
        (sel) => document.querySelector<HTMLElement>(sel)!.scrollTop,
        SCROLLER,
      );
      await page.waitForTimeout(400);
      await page.reload();
      await page.waitForSelector(SCROLLER, { timeout: 60_000 });
      // The stream restarts from its first rows: the saved offset is reachable
      // only once enough rows landed again. It must be held from then on.
      await page.waitForFunction(
        ({ sel, saved }) => {
          const sc = document.querySelector<HTMLElement>(sel);
          return sc !== null && sc.scrollHeight - sc.clientHeight >= saved + 50;
        },
        { sel: SCROLLER, saved },
        { timeout: 30_000 },
      );
      const after = await painted(page, 1000);
      const off = after.filter((f) => Math.abs(f.scrollTop - saved) > tol);
      r.ok(
        at(
          "6. parked, then reloaded: reopens parked at the saved offset and holds it",
        ),
        after.length > 0 && off.length === 0 && !atEnd(after.at(-1)!, tol),
        `saved ${fmt(saved)}; ${off.length}/${after.length} frames elsewhere (last ${fmt(after.at(-1)?.scrollTop ?? NaN)}, end ${fmt(after.at(-1)?.distance ?? NaN)} px below)`,
      );

      // 7. Following, reloaded: it reopens following.
      // (Already following when step 6 failed: no button to press.)
      if ((await page.locator(JUMP).count()) === 1) {
        const jump2 = await centre(page, JUMP);
        await page.mouse.click(jump2.x, jump2.y);
      }
      await page.waitForTimeout(400);
      await page.reload();
      await page.waitForSelector(SCROLLER, { timeout: 60_000 });
      await page.waitForTimeout(500);
      await following(
        "7. following, then reloaded: reopens following at the end",
      );
      await page.close();
    }
});

console.log(
  `${readAtStep} frames read at their rendering step (the DOM changed between the paint and the after-paint read)`,
);
await r.finish();
