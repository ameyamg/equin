import { boolField } from "@plugins/fields/plugins/bool/plugins/config/core";

/**
 * The `trashed` field of a trashable window collection — listed in its own
 * `fields` under exactly that name:
 *
 *   liveCollection("x.items", { from, pick: [..., "deletedAt"],
 *     fields: { trashed: trashedField }, ... })
 *
 * Served by `trashableServe` (server), which binds it to `deleted_at IS NOT
 * NULL` and makes it the collection's default scope: a read whose filter
 * names no `trashed` lists live rows only; `trashed: true` lists the trash.
 * The serve helper requires the name (its binding and default name
 * `trashed`, a tsc error on a collection that lists it otherwise).
 */
export const trashedField = boolField({ label: "Trashed" });
