import type { KeyboardEvent, MouseEvent } from "react";
import type {
  DraggableAttributes,
  DraggableSyntheticListeners,
} from "@dnd-kit/core";
import type { FocusStopProps } from "@plugins/primitives/plugins/dom/plugins/focus-group/web";
import {
  gestureOf,
  linkProps,
} from "@plugins/primitives/plugins/link-gesture/web";
import type { Gesture } from "@plugins/primitives/plugins/link-gesture/core";

/** The row the latest gesture's first click landed on (see `onDoubleClick`). */
let firstClickTarget: EventTarget | null = null;

/** What a click on a row does to a Finder-style row selection. */
export type RowSelectionClick = "click" | "toggle" | "range";

/**
 * A tree row's pointer gestures AND its stop, as props for the ONE element
 * that is the row — whatever draws it (a flex row, a table row). Click selects
 * (a link click when `selectHref` is given: ⌘/Ctrl- and middle-click open it
 * in a new browser tab), or opens when `clickOpens`; double-click opens. The
 * second click of a double-click does not select again, so a click-to-toggle
 * row is not toggled back by the very gesture that opens it.
 *
 * The keys are the `stop`'s (`useTreeRow().stop`): required, so a row with
 * gestures is always focusable and walked with the arrow keys. Its `ref` is
 * returned for the caller to compose with its own.
 *
 * A draggable row passes its dnd-kit `drag` source here, never spread beside
 * the result: its attributes carry their own `tabIndex` / `role` and its
 * listeners a keyboard-drag `onKeyDown`, which, spread after the stop, made
 * every row a Tab stop and took Enter / Space from it. Composed here, the
 * stop's focusability wins and the drag's key handler sees only the keys the
 * stop left alone (so Enter / Space activate the row, never start a drag).
 *
 * With `selection` (the view keeps a Finder-style row selection), a
 * Shift-click is a `range` and a ⌘/Ctrl-click a `toggle` — selection ONLY: the
 * row is not followed, and ⌘-click is no longer the new-tab link gesture
 * (middle-click still is). A plain click reports `click`, then does what it
 * always did.
 */
export function treeRowGestures({
  stop,
  onSelect,
  selectHref,
  onOpen,
  clickOpens = false,
  selection,
  drag,
}: {
  stop: FocusStopProps;
  drag?: {
    attributes: DraggableAttributes;
    listeners: DraggableSyntheticListeners;
  };
  onSelect?: (gesture: Gesture) => void;
  selectHref?: () => string;
  onOpen?: () => void;
  clickOpens?: boolean;
  selection?: (gesture: RowSelectionClick) => void;
}) {
  // A link row's select click reads its gestures (⌘-click opens the href in a
  // browser tab); the aux/mousedown halves catch the middle button.
  const selectLink =
    onSelect && selectHref
      ? linkProps({ open: onSelect, href: selectHref })
      : undefined;
  const selectClick =
    selectLink?.onClick ??
    (onSelect && ((e: MouseEvent) => onSelect(gestureOf(e))));
  const onClick =
    onOpen || selection
      ? (e: MouseEvent) => {
          // `detail` counts the clicks of one gesture; the second click of
          // a double-click belongs to `onOpen`, not to another select.
          if (onOpen && e.detail > 1) return;
          if (selection) {
            if (e.shiftKey || e.metaKey || e.ctrlKey) {
              // A modified click only reshapes the selection: never followed,
              // never a new tab, never the start of a text selection.
              e.preventDefault();
              selection(e.shiftKey ? "range" : "toggle");
              return;
            }
            selection("click");
          }
          firstClickTarget = e.currentTarget;
          if (onOpen && clickOpens) onOpen();
          else if (selectLink) selectLink.onClick(e);
          else onSelect?.(gestureOf(e));
        }
      : selectClick;
  const dragKeyDown = drag?.listeners?.onKeyDown as
    ((e: KeyboardEvent) => void) | undefined;
  return {
    ...drag?.attributes,
    ...drag?.listeners,
    onClick,
    onAuxClick: selectLink?.onAuxClick,
    onMouseDown: selectLink?.onMouseDown,
    onDoubleClick:
      onOpen && !clickOpens
        ? (e: MouseEvent) => {
            // Only a double-click whose FIRST click landed on this row: when
            // that click opened something and the row under the pointer was
            // replaced in between, the second click is not this row's.
            if (e.currentTarget !== firstClickTarget) return;
            onOpen();
          }
        : undefined,
    ...stop,
    onKeyDown: dragKeyDown
      ? (e: KeyboardEvent<HTMLElement>) => {
          stop.onKeyDown(e);
          if (!e.defaultPrevented) dragKeyDown(e);
        }
      : stop.onKeyDown,
  };
}
