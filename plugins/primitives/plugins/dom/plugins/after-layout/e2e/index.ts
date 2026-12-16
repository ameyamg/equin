/**
 * e2e barrel for after-layout: read painted frames in a page the way the app
 * does. `installPaintedFramesOnPage(page)` injects core's
 * `installPaintedFrames` — the same function text — as an init script, so it
 * wraps the browser's `ResizeObserver` before any app code creates one; a
 * script then reads frames inside `page.evaluate` through
 * `(window as PaintedFramesWindow).__equinPaintedFrames.watch(measure, onFrame)`.
 */
import type { Page } from "playwright";
import {
  installPaintedFrames,
  type PaintedFrames,
} from "@plugins/primitives/plugins/dom/plugins/after-layout/core";

/** The page's window once {@link installPaintedFramesOnPage} ran. */
export interface PaintedFramesWindow {
  __equinPaintedFrames: PaintedFrames;
}

/** Install the painted-frame watch in every document `page` loads from now
 * on: call before the page's first navigation. */
export async function installPaintedFramesOnPage(page: Page): Promise<void> {
  await page.addInitScript({
    content: `window.__equinPaintedFrames = (${installPaintedFrames.toString()})(window);`,
  });
}
