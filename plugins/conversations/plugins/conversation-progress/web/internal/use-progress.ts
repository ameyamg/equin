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
 * A row of a conversation list carries it (`$columns`: the exposure folds into
 * every list whose rows are conversations, the queue's pushed sets included),
 * so it is read from the row — drawn in the same frame as the row, with no
 * read of its own. A missing slice THROWS (`read`): a list whose server half
 * did not fold it is a bug, never a silent second read. Anything else (the
 * conversation pane's toolbar, holding an id) reads the one lookup row by id;
 * a row with `$columns` reads nothing there (`id: null`), so the hooks' order
 * stays fixed.
 */
export function useProgressFor(conv: {
  readonly id: string;
  readonly $columns?: ContributedColumns;
}): ResourceResult<ConversationPhase | null> {
  const columns = conv.$columns;
  const point = useLive(conversationProgressRows, {
    id: columns === undefined ? conv.id : null,
  });
  const fromRow =
    columns === undefined
      ? undefined
      : conversationProgressColumns.read({ $columns: columns });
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
