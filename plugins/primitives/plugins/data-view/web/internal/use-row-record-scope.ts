import { useMemo } from "react";
import { useEventCallback } from "@plugins/primitives/plugins/latest-ref/web";
import {
  useRecordScope,
  type RecordScope,
} from "@plugins/primitives/plugins/ui-context/web";
import { HELD_ROW_KEYS_ATTR, type FieldDef } from "../../core";
import { PAGE_PLACEHOLDER_ATTR } from "./use-visible-row-keys";

interface Held {
  rowSets: readonly (readonly unknown[])[];
  rowKey: (row: unknown, index: number) => string;
  fields: readonly FieldDef<unknown>[];
}

/**
 * Makes every row this DataView draws say which record it is, to the element
 * picker (ui-context's record scope): the rows host is the scope, its kind
 * the surface (`storageKey` — greppable to its `defineDataView`), and a key
 * is a record only when one of the rows the body holds has it — so a
 * `data-row-key` some other primitive stamps inside a row (a tree, a data
 * table in a detail) is never claimed as this list's.
 *
 * Not a record: a page placeholder (its key is a page's) and a closed fold
 * row (it wears its first member's key, but stands for the whole group).
 *
 * The title is the record's name only when the schema says which field that
 * is — `primary`, else the first `text` field — and its value is a string: a
 * timestamp or an enum id read as "the name" would mislabel the chip.
 *
 * One registration per DataView, nothing per row and nothing per view: every
 * view already stamps `data-row-key` on its rows (the viewport measures them
 * by it). The key → row index is built once per render's rows, on the first
 * read (the picker reads on every hovered element).
 */
export function useRowRecordScope(
  host: HTMLElement | null,
  kind: string,
  rowSets: readonly (readonly unknown[])[],
  rowKey: (row: unknown, index: number) => string,
  fields: readonly FieldDef<unknown>[],
): void {
  const read = useEventCallback((): Held => ({ rowSets, rowKey, fields }));
  const scope = useMemo(() => rowRecordScope(kind, read), [kind, read]);
  useRecordScope(host, scope);
}

/** The scope over the rows `read` returns (the latest render's); the key index
 *  is built once per rows / key / … identity, on the first read. A plain
 *  function: its closure keeps the index across reads, outside React. */
function rowRecordScope(kind: string, read: () => Held): RecordScope {
  let indexed: { of: Held; byKey: Map<string, unknown> } | null = null;
  const byKeyOf = (held: Held): Map<string, unknown> => {
    const of = indexed?.of;
    if (
      of?.rowKey !== held.rowKey ||
      of.rowSets.length !== held.rowSets.length ||
      of.rowSets.some((rows, i) => rows !== held.rowSets[i])
    ) {
      const byKey = new Map<string, unknown>();
      for (const rows of held.rowSets) {
        rows.forEach((row, i) => {
          const key = held.rowKey(row, i);
          if (!byKey.has(key)) byKey.set(key, row);
        });
      }
      indexed = { of: held, byKey };
    }
    return indexed!.byKey;
  };
  return {
    kind,
    describe: (key, rowEl) => {
      if (
        rowEl.hasAttribute(PAGE_PLACEHOLDER_ATTR) ||
        rowEl.hasAttribute(HELD_ROW_KEYS_ATTR) ||
        rowEl.hasAttribute("data-fold-row")
      ) {
        return null;
      }
      const held = read();
      const byKey = byKeyOf(held);
      if (!byKey.has(key)) return null;
      const nameField =
        held.fields.find((f) => f.primary === true) ??
        held.fields.find((f) => f.type === "text");
      const value = nameField?.value?.(byKey.get(key));
      return typeof value === "string" ? { title: value } : {};
    },
  };
}
