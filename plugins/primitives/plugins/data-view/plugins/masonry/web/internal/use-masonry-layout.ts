import { useState } from "react";
import type {
  DataViewPagePlaceholders,
  DataViewSection,
} from "@plugins/primitives/plugins/data-view/core";
import {
  layoutMasonry,
  sameGeometry,
  seedAfter,
  seedsAt,
  type MasonryGeometry,
  type MasonryLayout,
} from "../../core";

interface Phase {
  keys: readonly string[];
  aspects: readonly number[];
  geometry: MasonryGeometry;
  releasedAbove: boolean;
  layout: MasonryLayout;
  /** Each released tile's seed (what a band starting at it continues with),
   *  under this geometry, while pages stand above. */
  released: ReadonlyMap<string, readonly number[]>;
}

/**
 * One band's layout, kept in phase with a paged read.
 *
 * With nothing released above the band, its tiles are placed from its top.
 * While pages of its read stand above it as placeholders (the flat read's for
 * the implicit section, else the section's own), a release must move no
 * surviving tile: the band continues the layout it drew — each column starts
 * at its bottom after the released tiles, measured from the first survivor's
 * top ({@link seedAfter}) — under a placeholder exactly that tall (the
 * released tiles' advances, which sum to it since tops never decrease). The
 * seed is kept while the same head stands. Each released tile's seed is kept
 * too, so a later page landing back first (its head released, an earlier
 * page still above) continues the same layout. A new geometry (zoom, width)
 * while released lays out from the top again — the tiles move anyway.
 */
export function useMasonryLayout(
  section: DataViewSection<unknown>,
  flatPlaceholders: DataViewPagePlaceholders | undefined,
  keys: readonly string[],
  aspects: readonly number[],
  geometry: MasonryGeometry,
): MasonryLayout {
  const placeholders =
    section.paging?.placeholders ??
    (section.key === null ? flatPlaceholders : undefined);
  const releasedAbove = (placeholders?.before.length ?? 0) > 0;
  const [phase, setPhase] = useState<Phase>(() => ({
    keys,
    aspects,
    geometry,
    releasedAbove,
    layout: layoutMasonry(aspects, geometry, null),
    released: new Map(),
  }));
  // Keyed on content, not identity: a render-phase update re-renders at once,
  // so inputs re-minted each render would loop forever.
  if (
    phase.releasedAbove !== releasedAbove ||
    !sameGeometry(phase.geometry, geometry) ||
    (phase.keys !== keys && !sameList(phase.keys, keys)) ||
    (phase.aspects !== aspects && !sameList(phase.aspects, aspects))
  ) {
    const continues = releasedAbove && sameGeometry(phase.geometry, geometry);
    // The head's seed is read before the landed tiles leave the map.
    const seed = continues ? seedFor(phase, phase.released, keys) : null;
    const released = continues ? releasedSeeds(phase, keys) : new Map();
    const next: Phase = {
      keys,
      aspects,
      geometry,
      releasedAbove,
      layout: layoutMasonry(aspects, geometry, seed),
      released,
    };
    setPhase(next);
    return next.layout;
  }
  return phase.layout;
}

/** The seed `keys` continue `prev` with: the same head keeps its seed, a
 *  later head of `prev` starts after the tiles before it, a released head
 *  takes the seed it was released with, any other starts flush. */
function seedFor(
  prev: Phase,
  released: ReadonlyMap<string, readonly number[]>,
  keys: readonly string[],
): readonly number[] | null {
  const head = keys[0];
  if (head === undefined) return null;
  const at = prev.keys.indexOf(head);
  if (at === 0) return prev.layout.seed;
  if (at > 0) return seedAfter(prev.layout, at);
  return released.get(head) ?? null;
}

/** `prev`'s released seeds, plus those of its tiles `keys` no longer holds,
 *  less the tiles drawn again. Bounded by the rows the read released. */
function releasedSeeds(
  prev: Phase,
  keys: readonly string[],
): Map<string, readonly number[]> {
  const held = new Set(keys);
  const leaving: number[] = [];
  prev.keys.forEach((k, i) => {
    if (!held.has(k)) leaving.push(i);
  });
  const next = new Map<string, readonly number[]>();
  for (const [k, seed] of prev.released) if (!held.has(k)) next.set(k, seed);
  for (const [i, seed] of seedsAt(prev.layout, leaving))
    next.set(prev.keys[i]!, seed);
  return next;
}

function sameList<T>(a: readonly T[], b: readonly T[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
