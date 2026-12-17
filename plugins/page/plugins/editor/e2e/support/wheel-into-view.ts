import type { Locator } from "playwright";

/**
 * Bring `target` on screen with the wheel, as a reader would: left where it
 * is when it already shows (40 px inside the scroller's box), else wheeled
 * to the scroller's middle.
 *
 * The Pages panes are owned by the scroll owner (task 11 stage 2b): a script's
 * `scrollTop` write or `scrollIntoView` is nobody's scroll and the owner puts
 * it back, so a fixture that positions the page must move it as reader input.
 * Returns once the scroller's offset has been still for two reads 100 ms
 * apart: a wheel's scroll can still be landing when the target first reads
 * as on screen, and a box measured then is not where it rests.
 */
export async function wheelIntoView(target: Locator): Promise<void> {
  const page = target.page();
  const read = () =>
    target.evaluate((el) => {
      let s: HTMLElement | null = el.parentElement;
      while (s && !/(auto|scroll)/.test(getComputedStyle(s).overflowY))
        s = s.parentElement;
      if (!s) throw new Error("wheelIntoView: no scroller around the target");
      const box = s.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      return {
        x: box.left + box.width / 2,
        y: box.top + box.height / 2,
        shows: r.top >= box.top + 40 && r.bottom <= box.bottom - 40,
        delta: r.top + r.height / 2 - (box.top + box.height / 2),
        scrollTop: s.scrollTop,
      };
    });
  for (let pass = 0; ; pass++) {
    const at = await read();
    if (at.shows || Math.abs(at.delta) < 40) break;
    if (pass === 4)
      throw new Error(
        `wheelIntoView: the target is still ${Math.round(at.delta)} px from the scroller's middle after 4 wheels`,
      );
    await page.mouse.move(at.x, at.y);
    await page.mouse.wheel(0, at.delta);
    await page.waitForTimeout(300);
  }
  let last = (await read()).scrollTop;
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(100);
    const now = (await read()).scrollTop;
    if (now === last) return;
    last = now;
  }
  throw new Error("wheelIntoView: the scroller never came to rest");
}
