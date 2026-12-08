import { z } from "zod";

/**
 * How a page was drawn at one moment, as data: whether in the phone layout,
 * whether that layout was a real phone's or this tab's Mobile view, how the
 * user was pointing and the viewport's size. Read once by `readPageView()`
 * (web) — e.g. when a task is filed about the page, so its agent knows the
 * user was on a phone — and put into words by {@link describePageView}.
 */
export const PageViewSchema = z.object({
  /** Drawn as a phone's (`useIsPhone()`): a real phone's window, or Mobile view. */
  phone: z.boolean(),
  /** This tab's Mobile view was on. */
  mobileView: z.boolean(),
  /** Pointing with a finger (`useIsTouch()`, Touch mode included). */
  touch: z.boolean(),
  /** The device is driven by a mouse or trackpad (`useHasMouse()`). */
  mouse: z.boolean(),
  /** The viewport, in CSS pixels. */
  width: z.number().int().nonnegative(),
  height: z.number().int().nonnegative(),
});
export type PageView = z.infer<typeof PageViewSchema>;

/**
 * A page view in words, short: the device, then the viewport — e.g.
 * `a real phone (viewport 390×844)`, `a desktop browser in Mobile view
 * (viewport 390×844)`. Mobile view is named, so it never reads as a phone.
 */
export function describePageView(view: PageView): string {
  const device = view.mouse
    ? view.phone
      ? "a desktop browser in Mobile view"
      : "a desktop browser"
    : view.phone
      ? "a real phone"
      : "a tablet";
  return `${device} (viewport ${view.width}×${view.height})`;
}
