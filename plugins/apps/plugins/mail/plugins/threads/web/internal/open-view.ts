import type { PaneViewParam } from "@plugins/primitives/plugins/pane/web";

/**
 * The index pane's address key holding the row a move into a view asked to
 * show (`MailHostProps.openRowId`): `;view.mail.threads.open=<row id>`,
 * beside the active view's own key, so a link or a reload opens it again.
 */
export const MAIL_OPEN_ROW = "mail.threads.open";

/**
 * Switch the Mail list to `viewId` (a history entry: Back returns), with
 * `rowId` the row it opens — written into the same entry; none clears the
 * last one asked for, so it never outlives the move that asked for it.
 */
export function openMailView(
  view: PaneViewParam,
  openRow: PaneViewParam,
  viewId: string,
  rowId: string | undefined,
): void {
  view.set(viewId, "push");
  openRow.set(rowId);
}
