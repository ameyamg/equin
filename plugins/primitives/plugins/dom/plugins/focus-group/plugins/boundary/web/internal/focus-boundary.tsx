import { createContext, useContext, useState, type ReactNode } from "react";

/**
 * A focus scope: what a `FocusGroup` (focus-group) may join. A group inside
 * another joins it as a segment only within one scope — React context
 * crosses a portal, so without one a popover opened from a gallery card
 * (its content portalled to the end of the page) joined the gallery's walk,
 * and Home in the popover's tag picker went to the first card behind it.
 *
 * Opaque: an identity, nothing to read.
 */
export interface FocusScope {
  readonly __focusScope: true;
}

const PAGE_SCOPE: FocusScope = Object.freeze({ __focusScope: true as const });

const ScopeContext = createContext<FocusScope>(PAGE_SCOPE);

/**
 * Content that is a focus scope of its own: a floating surface (ui-kit's
 * `OverlayPanel`, around every popover, menu, select and dialog) whose keys
 * must never walk the page behind it. Draws no element.
 */
export function FocusBoundary({
  children,
}: {
  children: ReactNode;
}): ReactNode {
  const [scope] = useState<FocusScope>(() =>
    Object.freeze({ __focusScope: true as const }),
  );
  return (
    <ScopeContext.Provider value={scope}>{children}</ScopeContext.Provider>
  );
}

/** The focus scope this component renders in (the page's outside any
 *  `FocusBoundary`). */
export function useFocusScope(): FocusScope {
  return useContext(ScopeContext);
}
