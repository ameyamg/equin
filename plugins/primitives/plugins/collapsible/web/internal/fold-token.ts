/**
 * The fold token: what links a collapsible's trigger to the box that folds its
 * content, without a string any code can copy.
 *
 * `useCollapsible` mints one per region it controls and hands it out only
 * inside `contentProps` / `partProps(key)`. `FoldMotion` reads the region's id
 * off it (so the trigger's `aria-controls` names the box that folds) and
 * registers under it while mounted. A box hand-built with the id cannot be
 * written: the id is not handed out, and a hand-built box registers nothing.
 *
 * The registry is what the fold check (`fold-check.ts`) reads: on a
 * closed→open flip, did a `FoldMotion` holding this token see it?
 */

declare const foldBrand: unique symbol;

/** Opaque: carried from `contentProps` to `FoldMotion`, never read. */
export type FoldToken = { readonly [foldBrand]: true };

/** One mounted `FoldMotion` under a token. */
export interface FoldEntry {
  /** The open state it last rendered. */
  open: boolean;
  /**
   * It saw its `open` flip to true while mounted (so it unfolded with
   * motion) — false for one that mounted already open, which is content
   * gated on `open` somewhere above it.
   */
  opened: boolean;
}

interface TokenState {
  id: string;
  folds: Set<FoldEntry>;
}

const tokens = new WeakMap<FoldToken, TokenState>();

/** A token for the region `id` (a `useId`, so stable across renders). */
export function mintFoldToken(id: string): FoldToken {
  const token = Object.freeze({}) as FoldToken;
  tokens.set(token, { id, folds: new Set() });
  return token;
}

function stateOf(token: FoldToken): TokenState {
  const state = tokens.get(token);
  if (state === undefined)
    throw new Error(
      "collapsible: a fold token that useCollapsible did not mint — spread contentProps / partProps(key) onto FoldMotion, never a hand-built object",
    );
  return state;
}

/** The region id the token stands for: the box's `id`, the trigger's `aria-controls`. */
export function foldRegionId(token: FoldToken): string {
  return stateOf(token).id;
}

/** Registers a mounted `FoldMotion` under its token (drawn or not); returns the release. */
export function registerFold(token: FoldToken, entry: FoldEntry): () => void {
  const { folds } = stateOf(token);
  folds.add(entry);
  return () => {
    folds.delete(entry);
  };
}

/** The `FoldMotion`s mounted under the token now. */
export function foldsUnder(token: FoldToken): ReadonlySet<FoldEntry> {
  return stateOf(token).folds;
}
