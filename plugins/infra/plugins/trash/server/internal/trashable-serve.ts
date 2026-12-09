import { isNull, sql, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import {
  expr,
  type ExprField,
} from "@plugins/network/plugins/live/plugins/query-resource/core";

/**
 * What a trashable window collection spreads into its `serveCollection`
 * options (see {@link trashableServe}).
 */
export interface TrashableServe {
  /** Binds the collection's `trashed` field (`trashedField`, core). */
  readonly columns: { readonly trashed: () => ExprField<boolean> };
  /** Live rows only, unless the read's filter names `trashed`. */
  readonly defaults: readonly [
    { readonly unless: "trashed"; readonly where: SQL },
  ];
}

/**
 * The one place the soft-delete predicate of a trashable WINDOW collection is
 * written. The collection lists `trashed: trashedField` (core) and picks
 * `deletedAt`; its serve call spreads this:
 *
 *   serveCollection(items, { from: _items, ...trashableServe({ deletedAt: _items.deletedAt }) })
 *
 * - `columns.trashed` — `deleted_at IS NOT NULL`, an expression field, so it
 *   filters, sorts and groups like a column.
 * - `defaults` — `deleted_at IS NULL`, ANDed into every window, grouping and
 *   count tuple whose filter does not name `trashed`. So a read that does not
 *   ask about the trash lists live rows only; `{ trashed: true }` lists only
 *   the trash; `{ trashed: false }` is the default made explicit.
 * - By-id reads (`:rows` — `{ id }` / `{ ids }`) apply no default: an id
 *   names its record, so a trashed row resolves by id (its `trashed` /
 *   `deletedAt` say so). A reader that must not show a trashed row checks
 *   `row.trashed`.
 *
 * A collection binding columns or defaults of its own merges them, never
 * spreads after this (a later `columns` / `defaults` key replaces this one):
 * `columns: { ...trash.columns, own }` (a `columns` without `trashed` is a
 * tsc error), `defaults: [...trash.defaults, own]`.
 *
 * `deletedAt` is the served table's own column (the compile throws on another
 * table's).
 */
export function trashableServe(opts: { deletedAt: PgColumn }): TrashableServe {
  const trashed = expr(sql`${opts.deletedAt} IS NOT NULL`, {
    decoder: Boolean,
    sqlType: "boolean",
    notNull: true,
  });
  return {
    columns: { trashed: () => trashed },
    defaults: [{ unless: "trashed", where: isNull(opts.deletedAt) }],
  };
}
