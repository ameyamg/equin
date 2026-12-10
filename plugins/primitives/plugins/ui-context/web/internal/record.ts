import { useEffect } from "react";

/**
 * Which data record an element belongs to — the third thing a pick can say
 * about where it is, beside the lineage (which plugins composed it) and the
 * element itself (what it says).
 *
 * The lineage is composition only: every row of a list is drawn by the same
 * contributions, so a pick on one app tile and on the next read the same. The
 * record is what tells them apart.
 *
 * Two marks, both already on the page for other reasons or added once per set
 * of records, never per row:
 *
 * - the **row**: the element a record is drawn in carries its key as
 *   `data-row-key` ({@link RECORD_KEY_ATTR}) — every DataView view stamps it
 *   (its viewport measures rows by it), and so do the primitives that draw a
 *   DataView's rows (tree, data-table);
 * - the **scope**: the element holding a set of records registers, with
 *   {@link useRecordScope}, what kind of records they are and how to describe
 *   one by its key. The description is read only while the picker reads an
 *   element, so a list pays nothing per row and nothing until someone picks.
 *
 * A row is described by its nearest registered ancestor scope; a row under no
 * scope, or one its scope does not recognise as a record (a page
 * placeholder), says nothing, and the walk goes on to the row around it.
 */

/** The attribute a drawn record carries its key in. */
export const RECORD_KEY_ATTR = "data-row-key";

/** What a scope knows about one of its records. */
export interface RecordDescription {
  /** The record's human title (its name), when it has a text one. */
  title?: string;
}

export interface RecordScope {
  /** What the records are — a stable, greppable id (a DataView's surface,
   *  e.g. `home.apps`). */
  kind: string;
  /**
   * The record drawn in `row` under `key`, or `null` when that element is not
   * one of this scope's records (a placeholder standing in for a page of
   * them, a row of a primitive nested inside one of its rows) — the walk then
   * goes on up. Called by `collectMeta`, so on every element the picker
   * hovers: keep it a lookup, not a scan.
   */
  describe: (key: string, row: Element) => RecordDescription | null;
}

/** The record an element belongs to. */
export interface RecordRef {
  kind: string;
  key: string;
  title?: string;
}

const scopes = new WeakMap<Element, RecordScope>();

/**
 * Registers `el` as the scope of the records drawn inside it, for as long as
 * the calling component is mounted with that element. Pass a stable `scope`
 * (memoized) — a new one re-registers, which is cheap but needless.
 */
export function useRecordScope(el: Element | null, scope: RecordScope): void {
  useEffect(() => {
    if (!el) return;
    scopes.set(el, scope);
    return () => {
      if (scopes.get(el) === scope) scopes.delete(el);
    };
  }, [el, scope]);
}

function nearestScope(row: Element): RecordScope | undefined {
  for (let cur = row.parentElement; cur; cur = cur.parentElement) {
    const scope = scopes.get(cur);
    if (scope) return scope;
  }
  return undefined;
}

/**
 * The record `el` sits in: its nearest row (itself included) its nearest scope
 * recognises, walking past a row its scope does not (a page placeholder, a
 * row stamped by a primitive the scope does not hold) to the next one up.
 * `undefined` outside every recognised row.
 */
export function collectRecord(el: Element): RecordRef | undefined {
  for (
    let row = el.closest(`[${RECORD_KEY_ATTR}]`);
    row;
    row = row.parentElement?.closest(`[${RECORD_KEY_ATTR}]`) ?? null
  ) {
    const key = row.getAttribute(RECORD_KEY_ATTR);
    const scope = key ? nearestScope(row) : undefined;
    const described = key && scope ? scope.describe(key, row) : null;
    if (!key || !scope || !described) continue;
    const title = described.title?.replace(/\s+/g, " ").trim();
    return { kind: scope.kind, key, ...(title ? { title } : {}) };
  }
  return undefined;
}
