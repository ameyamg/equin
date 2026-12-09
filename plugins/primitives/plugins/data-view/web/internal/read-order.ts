import {
  compareScalars,
  type FilterScalar,
} from "@plugins/network/plugins/live/plugins/filter/core";

/**
 * A live read's row order as a comparison: its query's `orderBy`, each
 * column read off the row by its wire name in its direction (NULL last
 * either way, the collections' NULLS LAST), then the id ascending — the
 * total order the server answers the window in. What places a row the read
 * does not hold (an open fold row's anchor) where the read would put it.
 */
export function readOrderComparator(
  orderBy: readonly (readonly [string, "asc" | "desc"])[],
  idColumn: string,
): (a: unknown, b: unknown) => number {
  return (a, b) => {
    for (const [column, direction] of orderBy) {
      const x = scalarOf(a, column);
      const y = scalarOf(b, column);
      if (x === null && y === null) continue;
      if (x === null) return 1;
      if (y === null) return -1;
      const c = compareScalars(x, y);
      if (c !== 0) return direction === "desc" ? -c : c;
    }
    return compareScalars(
      String(fieldOf(a, idColumn)),
      String(fieldOf(b, idColumn)),
    );
  };
}

function fieldOf(row: unknown, column: string): unknown {
  const o = row as Record<string, unknown>;
  if (!Object.hasOwn(o, column)) {
    throw new Error(
      `data-view read order: the row has no "${column}" — a read's order column is a field of its rows`,
    );
  }
  return o[column];
}

/** A column's value as the order compares it (an instant as epoch ms). */
function scalarOf(row: unknown, column: string): FilterScalar | null {
  const v = fieldOf(row, column);
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.getTime();
  if (
    typeof v === "string" ||
    typeof v === "number" ||
    typeof v === "boolean"
  ) {
    return v;
  }
  throw new Error(
    `data-view read order: "${column}" holds a ${typeof v}, which no read orders by`,
  );
}
