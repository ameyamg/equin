import { createContext, useContext, type ReactNode } from "react";
import type { ViewState } from "../../core";

const ActiveStateContext = createContext<ViewState | null>(null);

/** Puts the active view's applied state (sort, filter, grouping, …) under a DataView's body. */
export function ActiveStateProvider({
  state,
  children,
}: {
  state: ViewState;
  children: ReactNode;
}): ReactNode {
  return <ActiveStateContext value={state}>{children}</ActiveStateContext>;
}

/**
 * The view's applied state, read anywhere inside a DataView — its rows, an
 * item action, a group header — so a row action can act in the view's own
 * order and grouping (play from this row on, in this sort, within this
 * group). Read-only: the toolbar's controls (`useDataViewControls`) change
 * it. Throws outside a DataView.
 */
export function useDataViewActiveState(): ViewState {
  const state = useContext(ActiveStateContext);
  if (state === null) {
    throw new Error(
      "useDataViewActiveState must be used inside a DataView (its body, rows, item actions or group headers)",
    );
  }
  return state;
}
