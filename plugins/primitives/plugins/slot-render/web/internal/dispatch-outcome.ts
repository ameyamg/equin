/**
 * The outcome a `defineDispatchSlot` `.Dispatch` publishes to its subtree: did a
 * contribution handle this render, or did the slot's `fallback` (or nothing) run?
 *
 * The value is deliberately THREE PRIMITIVES and nothing more. Carrying the
 * render `props` or the matched `Contribution` object would make the context
 * value change identity on every render of the hottest paths in the app (the
 * conversation transcript dispatches once per event row, per tool card), forcing
 * a re-render of every consumer on churn that says nothing new. Consumers that
 * need the props already have them — they are rendered *by* the dispatch, or
 * receive them from the same parent. What only the slot knows is whether
 * anything matched, and that is exactly what is published.
 */
import { createContext, useContext } from "react";

export interface DispatchOutcome {
  /** Slot id of the nearest enclosing `.Dispatch`. */
  readonly slotId: string;
  /** The dispatch key for that render, i.e. `config.key(props)`. */
  readonly key: string;
  /** What handled this render — see {@link DispatchState}. */
  readonly state: DispatchState;
}

/**
 * - `matched` — a contribution handled it.
 * - `fallback` — nothing on the page handles it: the slot's whole list has
 *   registered, and the `fallback` rendered (or nothing did).
 * - `pending` — nothing has handled it YET: the `fallback` rendered, but a
 *   plugin the page's list catalog lists for this slot has not registered
 *   (the deferred tier is still loading it), so this is no verdict. A reader
 *   reacting to "nothing handles this" (a missing-renderer report, an "add a
 *   renderer" action) waits for `fallback`.
 */
export type DispatchState = "matched" | "pending" | "fallback";

/**
 * Internal — NOT barrel-exported. `.Dispatch` is the single writer; a consumer
 * that could provide this could lie about whether its subtree was handled.
 */
export const DispatchOutcomeContext = createContext<DispatchOutcome | null>(
  null,
);

/**
 * Reads the outcome of the NEAREST enclosing `.Dispatch`, or `null` when
 * rendered outside any dispatch slot.
 */
export function useDispatchOutcome(): DispatchOutcome | null {
  return useContext(DispatchOutcomeContext);
}
