import { useEffect } from "react";

/**
 * Whether a press at (`clientX`, `clientY`) on `el` lands on its scrollbar —
 * outside its client area (what its content is drawn in) and inside its
 * borders. Classic scrollbars only: an overlay scrollbar (macOS's default)
 * takes no room, so a press on it lands on the content under it and cannot be
 * told from a press on that content.
 */
export function pressOnScrollbar(
  el: Element,
  press: { clientX: number; clientY: number },
): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const style = getComputedStyle(el);
  // Only a box that scrolls draws a scrollbar. Asked first, from style alone:
  // an inline box (a span, a link) has a client width of 0 and would read as
  // all bar, and the geometry below forces a layout.
  if (!scrollsOn(style.overflowX) && !scrollsOn(style.overflowY)) return false;
  const border = (side: string) =>
    parseFloat(style.getPropertyValue(`border-${side}-width`)) || 0;
  const [left, top] = [border("left"), border("top")];
  const right = el.offsetWidth - border("right");
  const bottom = el.offsetHeight - border("bottom");
  // No room taken by a bar on either axis: nothing to press.
  if (right - left - el.clientWidth <= 0 && bottom - top - el.clientHeight <= 0)
    return false;
  const rect = el.getBoundingClientRect();
  // A transform scales the box on screen, never `clientWidth` / `offsetWidth`.
  const x = ((press.clientX - rect.left) * el.offsetWidth) / rect.width;
  const y = ((press.clientY - rect.top) * el.offsetHeight) / rect.height;
  // Inside the borders (a press on a border is no scrollbar's)…
  if (x < left || x >= right || y < top || y >= bottom) return false;
  // …and outside the client area. `clientLeft` is the left border, plus a
  // vertical scrollbar drawn on the left (right-to-left).
  const cx = x - el.clientLeft;
  const cy = y - el.clientTop;
  return cx < 0 || cx >= el.clientWidth || cy < 0 || cy >= el.clientHeight;
}

const scrollsOn = (overflow: string) =>
  overflow === "auto" || overflow === "scroll";

/**
 * A press on a scrollbar never moves the focus — mounted once per page.
 *
 * The browser runs a scrollbar press through the focus rule of any press: the
 * nearest focusable box around it takes the focus (a popup, a scroller that
 * takes it). So with a search input focused, dragging the list's thumb beside
 * it moved the focus off the input and the typing went nowhere (the tag
 * picker, a filter's value picker, the Tasks pane; task-1796749420-9n0qni).
 * A scrollbar is no place to type or act: the press keeps the focus where it
 * is (`preventDefault` on its `mousedown`, which leaves the drag and the
 * track's paging to the browser — measured in Chrome). Nothing to keep when
 * nothing is focused.
 *
 * No flaw: what a press focuses is the browser's rule, not an API of ours; this
 * is the one place it is changed, for every scroller (raw ones included).
 */
export function ScrollbarPressKeepsFocus(): null {
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const active = document.activeElement;
      if (active === null || active === document.body) return;
      if (!(e.target instanceof Element) || !pressOnScrollbar(e.target, e))
        return;
      e.preventDefault();
    };
    document.addEventListener("mousedown", onDown, { capture: true });
    return () =>
      document.removeEventListener("mousedown", onDown, { capture: true });
  }, []);
  return null;
}
