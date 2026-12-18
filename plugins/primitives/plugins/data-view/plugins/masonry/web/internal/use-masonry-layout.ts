import { useState } from "react";
import type {
  DataViewPagePlaceholders,
  DataViewSection,
} from "@plugins/primitives/plugins/data-view/core";
import {
  placeMasonry,
  sameGeometry,
  type MasonryGeometry,
  type MasonryPlacement,
} from "../../core";

interface Phase {
  aspects: readonly number[];
  query: string;
  /** The rows the read's placeholders above the band stand for. */
  releasedRows: number;
  placement: MasonryPlacement;
}

/**
 * One band's placement, kept across its rows' changes so that none moves a
 * tile the reader sees ({@link placeMasonry}): rows taken at the head stack
 * up from the columns' tops, a removed row's hole closes on the side away
 * from the reader, and a page of a paged read released above the band (its
 * read's placeholders before it — the flat read's for the implicit section,
 * else the section's own) leaves every surviving tile where it was, under a
 * placeholder exactly as tall as the room it took, until it lands back where
 * it was.
 *
 * `query` names the question the rows answer (the view's search, filter,
 * sort, grouping): a new one is a new set of rows, laid out from scratch —
 * only the rows of one question changing are kept in place. A new question
 * leaving the rows as they were (a filter hiding none) moves nothing. Not
 * handled: a question whose rows come in a later render (a read answering
 * it later) — they are placed as an edit of the rows drawn, sound but
 * possibly uneven; the view is not told which question its rows answer.
 *
 * `readReader` reads the reader's line — the scroller's top edge, in px from
 * the band's top as last drawn (`null` when not known). It is read only when
 * the rows change, during that render, while the page still shows the band
 * as it was: where the reader is decides which side of a change moves.
 *
 * The placement's `moved` is how far the change moved the tile at the
 * reader's line. Nothing writes it: the band is its scroll owner's region,
 * and the owner keeps the reader's tile by its key.
 */
export function useMasonryLayout(
  section: DataViewSection<unknown>,
  flatPlaceholders: DataViewPagePlaceholders | undefined,
  keys: readonly string[],
  aspects: readonly number[],
  geometry: MasonryGeometry,
  query: string,
  readReader: () => number | null,
): MasonryPlacement {
  "use no memo";
  // "use no memo" -- the reader's line is read from the page (the DOM as last
  // committed) on a change of rows; compiled, the read would be cached on its
  // stable inputs and every later change placed against a stale reader.
  const placeholders =
    section.paging?.placeholders ??
    (section.key === null ? flatPlaceholders : undefined);
  let releasedRows = 0;
  for (const p of placeholders?.before ?? []) releasedRows += p.rows;
  const releasedAbove = releasedRows > 0;
  const [phase, setPhase] = useState<Phase>(() => ({
    aspects,
    query,
    releasedRows,
    placement: placeMasonry(null, keys, aspects, geometry, {
      reader: null,
      releasedAbove,
      releasing: false,
    }),
  }));
  const prev = phase.placement;
  // Keyed on content, not identity: a render-phase update re-renders at once,
  // so inputs re-minted each render would loop forever.
  if (
    phase.releasedRows !== releasedRows ||
    phase.query !== query ||
    !sameGeometry(prev.geometry, geometry) ||
    (prev.keys !== keys && !sameList(prev.keys, keys)) ||
    (phase.aspects !== aspects && !sameList(phase.aspects, aspects))
  ) {
    // A new question whose rows are the ones drawn changes nothing to place.
    const sameRows = prev.keys === keys || sameList(prev.keys, keys);
    const same =
      (phase.query === query || sameRows) &&
      sameGeometry(prev.geometry, geometry);
    const next: Phase = {
      aspects,
      query,
      releasedRows,
      placement: placeMasonry(same ? prev : null, keys, aspects, geometry, {
        reader: same ? readReader() : null,
        releasedAbove,
        releasing: releasedRows > phase.releasedRows,
      }),
    };
    setPhase(next);
    return next.placement;
  }
  return prev;
}

function sameList<T>(a: readonly T[], b: readonly T[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
