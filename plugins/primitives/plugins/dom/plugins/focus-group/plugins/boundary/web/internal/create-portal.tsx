import type { ReactNode, ReactPortal } from "react";
import { createPortal as createReactPortal } from "react-dom";
import { FocusBoundary } from "./focus-boundary";

/**
 * React's `createPortal`, its content a focus scope of its own
 * (`FocusBoundary`): a `FocusGroup` drawn through the portal never joins a
 * group of the tree it was rendered from. React context crosses a portal, so
 * without the scope a list in a sheet, a window or a popover joined the walk
 * of the page behind it — Home in it focused an item under the overlay.
 *
 * The only `createPortal` the repo may call (the
 * `focus-scope/portal-is-a-focus-scope` lint): a portal that forgets the
 * scope has no spelling. Same arguments, same reconciliation (the container
 * is still the portal's identity).
 */
export function createPortal(
  children: ReactNode,
  container: Element | DocumentFragment,
  key?: string | null,
): ReactPortal {
  return createReactPortal(
    <FocusBoundary>{children}</FocusBoundary>,
    container,
    key,
  );
}
