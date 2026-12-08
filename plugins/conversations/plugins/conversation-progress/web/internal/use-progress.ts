import type { ContributedColumns } from "@plugins/network/plugins/live/core";
import { mapRow, useLive } from "@plugins/network/plugins/live/web";
import {
  readyResource,
  type ResourceResult,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import { useMemo } from "react";
import {
  conversationProgressColumns,
  conversationProgressRows,
  type ConversationPhase,
} from "../../core";

/**
 * A conversation's phase — `null` when none is classified yet (determinate);
 * "not loaded yet" stays the loading arm, so it never reads as "no progress".
 *
 * A row of a list that folds the progress exposure carries it (`$columns`:
 * every list whose rows are conversations, the Queue's pushed sets included —
 * progress is not `writeHot`), so it is read from the row, drawn in the same
 * frame, with no read of its own. A slice is on a row exactly when its list
 * folds the exposure (every folded set is on every row), so a row without it
 * — no `$columns`, or a list that leaves it off (`baseExposures: false`) —
 * reads the one lookup row by id; a row carrying it reads nothing there
 * (`id: null`), so the hooks' order stays fixed.
 */
export function useProgressFor(conv: {
  readonly id: string;
  readonly $columns?: ContributedColumns;
}): ResourceResult<ConversationPhase | null> {
  const fromRow = conversationProgressColumns.carried(conv);
  const point = useLive(conversationProgressRows, {
    id: fromRow === undefined ? conv.id : null,
  });
  const phase =
    fromRow === undefined
      ? undefined
      : fromRow.classified
        ? fromRow.phase
        : null;
  return useMemo(
    () =>
      phase === undefined
        ? mapRow(point, (row) => (row === null ? null : row.phase))
        : readyResource(phase),
    [phase, point],
  );
}
