/**
 * The reader's wheel over a framed HTML body scrolls the thread.
 *
 * Why: an HTML body is a fitted frame (an opaque origin, as tall as the
 * message). A wheel over it is dispatched to the frame's document, never to
 * the page, and the frame — which never scrolls itself — chains the scroll
 * to the thread's scroller. That scroller is owned: its owner saw a scroll
 * with no reader input before it, took it for nobody's and wrote it back,
 * every notch — a newsletter filling the pane flickered and never scrolled
 * (task-1797527454-mppq2r). The text thread every other scroll script
 * drives has no frame.
 *
 * On `mail/thread-html` (one HTML message, 12 screens of sections), with the
 * pointer over the body: a wheel up at the top bounces (the wasted-scroll
 * hint hears the frame's gestures too), N wheel notches down move the thread
 * N notches, and a notch back up moves it back by one.
 *
 *   ./equin run plugins/apps/plugins/mail/plugins/reader/e2e/wheel-over-body.ts \
 *     [--browser chromium|webkit] [--dpr 2]
 */
import { webkit, type Page } from "playwright";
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
    why: "Drives real wheel input in Chromium and WebKit and reads offsets after the browser's own frame delivery: frame timing on a loaded host can make it flaky, so it must not gate anything unattended.",
  },
} satisfies E2eScript;

const URL = pathUrl("/debug/exhibit-stage/mail/thread-html");
const VIEWPORT = { width: 1400, height: 900 };
const SCROLLER = "[data-mail-thread]";
const NOTCH = 100;
const NOTCHES = 8;
/** Past WebKit's slowest measured frame (~410 ms) and the owner's settle. */
const LAND_MS = 1500;

const browsers = (arg("browser") ?? "chromium,webkit").split(",");
const dpr = Number(arg("dpr") ?? 2);
const r = report("mail reader — the wheel over a framed body");

const scrollTop = (page: Page) =>
  page.evaluate(
    (SCROLLER) => document.querySelector<HTMLElement>(SCROLLER)!.scrollTop,
    SCROLLER,
  );

async function run(label: string, openPage: () => Promise<Page>) {
  const page = await openPage();
  await boot(page, URL, {
    marker: `${SCROLLER} iframe`,
    timeoutMs: 60_000,
    settleMs: 1000,
  });
  // The body laid out (its reported height in), taller than the pane.
  await page.waitForFunction(
    (SCROLLER) => {
      const s = document.querySelector<HTMLElement>(SCROLLER);
      return s !== null && s.scrollHeight > s.clientHeight * 3;
    },
    SCROLLER,
    { timeout: 30_000 },
  );
  const at = await page.evaluate((SCROLLER) => {
    const s = document.querySelector<HTMLElement>(SCROLLER)!;
    const f = s.querySelector("iframe")!.getBoundingClientRect();
    const v = s.getBoundingClientRect();
    // On the body, inside the pane, for the whole run: below the pane's
    // middle, the body under it from the first notch to the last.
    return {
      x: f.left + f.width / 2,
      y: v.top + (v.height * 3) / 4,
      owned: s.hasAttribute("data-scroll-owned"),
      onFrame: f.top < v.top + (v.height * 3) / 4,
    };
  }, SCROLLER);
  r.ok(`${label}: the thread's scroller is owned`, at.owned);
  r.ok(`${label}: the pointer rests on the framed body`, at.onFrame);
  await page.mouse.move(at.x, at.y);
  await page.waitForTimeout(200);

  // At the top, a wheel up over the body scrolls nothing: it bounces, as it
  // does over the header (the bounce's detector hears the frame's gestures).
  const bounced = page
    .waitForFunction(
      () => document.querySelector("[data-overscroll-bounce]") !== null,
      undefined,
      { timeout: 5000 },
    )
    .then(
      () => true,
      () => false,
    );
  for (let i = 0; i < 4; i++) {
    await page.mouse.wheel(0, -NOTCH);
    await page.waitForTimeout(30);
  }
  r.ok(
    `${label}: a wheel up at the top, over the body, bounces`,
    await bounced,
  );
  await page.waitForFunction(
    () => document.querySelector("[data-overscroll-bounce]") === null,
    undefined,
    { timeout: 5000 },
  );
  r.ok(
    `${label}: the bounce left the thread at its top`,
    (await scrollTop(page)) === 0,
  );

  for (let i = 0; i < NOTCHES; i++) {
    await page.mouse.wheel(0, NOTCH);
    await page.waitForTimeout(250);
  }
  await page.waitForTimeout(LAND_MS);
  const down = await scrollTop(page);
  r.ok(
    `${label}: ${NOTCHES} notches down over the body move ${NOTCHES} notches`,
    Math.abs(down - NOTCHES * NOTCH) <= 1,
    `scrollTop ${down} want ${NOTCHES * NOTCH}`,
  );

  await page.mouse.wheel(0, -NOTCH);
  await page.waitForTimeout(LAND_MS);
  const up = await scrollTop(page);
  r.ok(
    `${label}: a notch back up moves one notch`,
    Math.abs(up - (down - NOTCH)) <= 1,
    `scrollTop ${up} want ${down - NOTCH}`,
  );
  await page.close();
}

if (browsers.includes("chromium"))
  await withBrowser(async (h) => {
    await run(
      `chromium @${dpr}x`,
      async () =>
        (await h.session({ viewport: VIEWPORT, deviceScaleFactor: dpr })).page,
    );
  });

if (browsers.includes("webkit")) {
  const browser = await webkit.launch();
  try {
    await run(`webkit @${dpr}x`, async () => {
      const ctx = await browser.newContext({
        viewport: VIEWPORT,
        deviceScaleFactor: dpr,
      });
      return ctx.newPage();
    });
  } finally {
    await browser.close();
  }
}

await r.finish();
