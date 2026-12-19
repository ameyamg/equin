import type { JsonValue } from "../types";

/**
 * Where in a document a merge outcome sits: object keys, and a list row as
 * `[<row key>]` (`[id:deps]`, `[item:x]`, `[label:y]`, `[s:literal]`) — never an
 * index, which means nothing once two sides reordered. The key is the one
 * every side's version of the row carries (`pairRows`), so `[label:Views]`
 * also names a `Views` header one side gave an `id`.
 */
export type MergePath = readonly string[];

/**
 * Why the merge could not decide a value by itself, so it made a provisional
 * pick (`FieldDecision` `picked`) the user may change:
 *
 * - `both-changed`: both sides changed the same value differently (or the
 *   user deleted what the update changed). Yours is in use.
 * - `delete-modify`: the update removed something the user changed. The
 *   update's (removed) is in use: keeping it may bring back a row whose
 *   source no longer exists.
 * - `order`: both sides reordered the same (non-reorder-tree) list
 *   differently. Your order is in use, set on purpose. The decision's sides
 *   are the list's row orders (row keys), not its rows.
 * - `unkeyed-list`: both sides changed a list whose rows cannot be paired
 *   across the sides (`pairRows`: a row with no key, a key twice, a row
 *   matching two of another side). Your list is in use.
 */
export type PickCause =
  "both-changed" | "delete-modify" | "order" | "unkeyed-list";

/** Which value is in force at a pick: a side's, or both changes combined. */
export type PickSide = "yours" | "theirs" | "both";

/**
 * A choice the merge made on the user's behalf that is worth showing them.
 *
 * - `picked`: the merge could not decide (`cause`, `PickCause`) and made a
 *   provisional pick, `inUse`. It records every side at `path` (`undefined`
 *   = absent; for `order`, the row keys in each side's order) and, when the
 *   two changes do not clash, `both`: the three-way of the value combining
 *   them (a text's lines, a list's rows or order) — what a review's Use both
 *   writes. The document always merges: a pick never leaves a conflict.
 * - `removed-dropped`: the user changed a field the current config no longer
 *   has; their value no longer applies and is dropped. `reason` is the
 *   descriptor's own (`retiredFields`), when it declared the removal.
 * - `removed-renamed`: the user changed a field the config renamed
 *   (`retiredFields[path].renamedTo`); their value is carried to `to`.
 */
export type FieldDecision =
  | {
      readonly kind: "picked";
      readonly cause: PickCause;
      readonly path: MergePath;
      readonly inUse: "yours" | "theirs";
      readonly base: JsonValue | undefined;
      readonly yours: JsonValue | undefined;
      readonly theirs: JsonValue | undefined;
      readonly both?: JsonValue;
    }
  | {
      readonly kind: "removed-dropped";
      readonly path: MergePath;
      readonly yours: JsonValue;
      readonly reason?: string;
    }
  | {
      readonly kind: "removed-renamed";
      readonly path: MergePath;
      readonly to: MergePath;
      readonly yours: JsonValue;
    };

/** A `picked` decision. */
export type PickedDecision = Extract<FieldDecision, { kind: "picked" }>;

/**
 * A list where the merge placed rows the update added into a list the user
 * changed — by the neighbour rule, which matched the committed placement in
 * only part of the history replay. The placement job may re-place exactly
 * these rows (`config_v2/plugins/auto-merge`).
 *
 * - `path`: the list, as a {@link MergePath}.
 * - `order`: the merge's order, as row keys (`id:x`, `item:y`, `s:z`).
 * - `movable`: the rows the update added (in `order`, absent from the user's
 *   side) — the only ones a re-placement may move; every other row keeps its
 *   relative order, which is the user's arrangement.
 */
export interface ListPlacement {
  readonly path: MergePath;
  readonly order: readonly string[];
  readonly movable: readonly string[];
}

export interface DeepMergeOutcome {
  /** `undefined` only when the merged root itself is absent. */
  readonly merged: JsonValue | undefined;
  readonly decisions: FieldDecision[];
  /** Lists holding rows the update added among the user's changes. */
  readonly placements: ListPlacement[];
}

type Obj = { [key: string]: JsonValue };
type Absent = JsonValue | undefined;

/** One spelling per value: object keys sorted (a save may reorder them). */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((k) => [k, canonical((value as Record<string, unknown>)[k])]),
  );
}

/**
 * Same value, object key order aside: a save that rewrote an object in its
 * schema's key order changed nothing (main's tasks.decisions override moved
 * `source` after `view` in rows the user never edited — read as edits, the
 * update's removal of those views became a conflict).
 */
const eq = (a: unknown, b: unknown): boolean =>
  a === b || JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

function isObj(v: unknown): v is Obj {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** The key kinds a list row may carry, strongest first. */
const KEY_KINDS = ["id", "item", "label"] as const;

/** A row's identity, by precedence `id` > `item` > `label` > the string itself. */
export function rowKey(row: JsonValue): string | null {
  if (typeof row === "string") return `s:${row}`;
  if (isObj(row)) {
    for (const kind of KEY_KINDS) {
      const value = row[kind];
      if (typeof value === "string") return `${kind}:${value}`;
    }
  }
  return null;
}

/** Every key a row carries (`id:x`, `label:y`, …), strongest first. */
function carriedKeys(row: JsonValue): string[] {
  if (typeof row === "string") return [`s:${row}`];
  if (!isObj(row)) return [];
  const keys: string[] = [];
  for (const kind of KEY_KINDS) {
    const value = row[kind];
    if (typeof value === "string") keys.push(`${kind}:${value}`);
  }
  return keys;
}

/** Whether `row` carries `key` (`label:Views` on `{ id, label: "Views" }` too). */
export function rowCarriesKey(row: JsonValue, key: string): boolean {
  return carriedKeys(row).includes(key);
}

/**
 * Whether two versions of a row are the same row: they agree at the first key
 * kind both carry. A header keyed by its `label` on one side and given an `id`
 * on the other (the layout editor stamps one on its first write,
 * `reorder/web/internal/area-writes.ts`) is still that header — its identity is
 * never which keys a side happens to hold.
 */
function sameRow(a: JsonValue, b: JsonValue): boolean {
  if (typeof a === "string" || typeof b === "string") return a === b;
  if (!isObj(a) || !isObj(b)) return false;
  for (const kind of KEY_KINDS) {
    const x = a[kind];
    const y = b[kind];
    if (typeof x === "string" && typeof y === "string") return x === y;
  }
  return false;
}

/**
 * The rows of several versions of one list, paired across them: per side, its
 * rows by a key every side spells the same way, in that side's order. A key is
 * the strongest kind every version of the row carries (`label:Views` for a
 * header one side gave an `id`), so a merge path names the row on every side.
 *
 * Null when the rows cannot be paired: a row without a key, two rows of one
 * side sharing one, or a row that pairs with two of another side (an id-less
 * `label:Views` against two `Views` headers with different ids).
 */
export function pairRows(
  sides: readonly (readonly JsonValue[])[],
): Map<string, JsonValue>[] | null {
  type Ref = { side: number; at: number };
  const refs: Ref[] = [];
  const byKey = new Map<string, number[]>();
  for (const [side, list] of sides.entries()) {
    const own = new Set<string>();
    for (const [at, row] of list.entries()) {
      const key = rowKey(row);
      if (key === null || own.has(key)) return null;
      own.add(key);
      const ref = refs.push({ side, at }) - 1;
      for (const k of carriedKeys(row)) {
        const at = byKey.get(k);
        if (at) at.push(ref);
        else byKey.set(k, [ref]);
      }
    }
  }
  const rowOf = (r: number) => sides[refs[r]!.side]![refs[r]!.at]!;

  // Union the rows of different sides that are the same row.
  const parent = refs.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!;
    return i;
  };
  for (const members of byKey.values())
    for (const [n, i] of members.entries())
      for (const j of members.slice(n + 1))
        if (refs[i]!.side !== refs[j]!.side && sameRow(rowOf(i), rowOf(j)))
          parent[find(i)] = find(j);

  const groups = new Map<number, number[]>();
  for (const i of refs.keys()) {
    const root = find(i);
    const group = groups.get(root);
    if (group) group.push(i);
    else groups.set(root, [i]);
  }
  const keyOf = new Map<number, string>();
  const used = new Set<string>();
  for (const [root, group] of groups) {
    const sidesHeld = new Set(group.map((i) => refs[i]!.side));
    if (sidesHeld.size !== group.length) return null;
    for (const [n, i] of group.entries())
      for (const j of group.slice(n + 1))
        if (!sameRow(rowOf(i), rowOf(j))) return null;
    const shared = carriedKeys(rowOf(group[0]!)).find((k) =>
      group.every((i) => rowCarriesKey(rowOf(i), k)),
    );
    if (shared === undefined || used.has(shared)) return null;
    used.add(shared);
    keyOf.set(root, shared);
  }

  const out = sides.map(() => new Map<string, JsonValue>());
  for (const [i, ref] of refs.entries())
    out[ref.side]!.set(keyOf.get(find(i))!, rowOf(i));
  return out;
}

/**
 * Place `key` in `seq` right after its nearest preceding neighbour in
 * `sideOrder` (the order of the side that added it), else right before its
 * nearest following one, else at the end.
 */
function insertAfterNeighbour(
  seq: string[],
  key: string,
  sideOrder: string[],
): void {
  const at = sideOrder.indexOf(key);
  for (let j = at - 1; j >= 0; j--) {
    const i = seq.indexOf(sideOrder[j]!);
    if (i >= 0) {
      seq.splice(i + 1, 0, key);
      return;
    }
  }
  for (let j = at + 1; j < sideOrder.length; j++) {
    const i = seq.indexOf(sideOrder[j]!);
    if (i >= 0) {
      seq.splice(i, 0, key);
      return;
    }
  }
  seq.push(key);
}

/**
 * A reorder tree's rows (`.items`): the user's arrangement is the point of the
 * document, so their order wins over a reorder by the update.
 */
const USER_ORDER_WINS_KEY = "items";

/**
 * The three-way merge of two JSON values against their common base — THE
 * algorithm behind config's Merge, its conflict banner and auto-merge.
 *
 * - A value only one side changed takes that side.
 * - Objects merge per key.
 * - Lists whose rows all carry a unique key merge per row; a row only one
 *   side added is placed after its neighbour from that side; in a reorder
 *   tree's `items` the user's order wins.
 * - Whatever it cannot decide it picks provisionally (`picked`, `PickCause`):
 *   yours for a value both changed, an order both changed or a list it
 *   cannot pair; the update's for a value it removed that you changed. So
 *   every input merges; the picks are listed for the user to confirm.
 *
 * Pure: nothing is mutated, `undefined` stands for an absent key.
 */
export function deepMerge(
  base: Absent,
  yours: Absent,
  theirs: Absent,
): DeepMergeOutcome {
  const sink: Sink = { decisions: [], placements: [] };
  const merged = mergeAt(base, yours, theirs, [], sink);
  return { merged, ...sink };
}

/** Where a merge collects what it chose and placed. */
interface Sink {
  decisions: FieldDecision[];
  placements: ListPlacement[];
}

function pick(
  sink: Sink,
  cause: PickCause,
  path: string[],
  inUse: "yours" | "theirs",
  sides: { base: Absent; yours: Absent; theirs: Absent },
): void {
  const both = combineBoth(cause, sides.base, sides.yours, sides.theirs);
  sink.decisions.push({
    kind: "picked",
    cause,
    path,
    inUse,
    base: sides.base,
    yours: sides.yours,
    theirs: sides.theirs,
    ...(both === undefined ? {} : { both }),
  });
}

function mergeAt(
  base: Absent,
  yours: Absent,
  theirs: Absent,
  path: string[],
  sink: Sink,
): Absent {
  if (eq(yours, base)) return theirs;
  if (eq(theirs, base) || eq(yours, theirs)) return yours;

  if (isObj(yours) && isObj(theirs) && (base === undefined || isObj(base))) {
    const b: Obj = base ?? {};
    const out: Obj = {};
    const keys = new Set([
      ...Object.keys(b),
      ...Object.keys(yours),
      ...Object.keys(theirs),
    ]);
    for (const key of keys) {
      const value = mergeAt(
        b[key],
        yours[key],
        theirs[key],
        [...path, key],
        sink,
      );
      if (value !== undefined) out[key] = value;
    }
    return out;
  }

  const listOrAbsent = (v: Absent) => v === undefined || Array.isArray(v);
  if (
    (Array.isArray(yours) || Array.isArray(theirs)) &&
    listOrAbsent(base) &&
    listOrAbsent(yours) &&
    listOrAbsent(theirs)
  ) {
    // A list one side created or removed whole is the empty list on that side.
    const paired = pairRows([
      (base as JsonValue[] | undefined) ?? [],
      (yours as JsonValue[] | undefined) ?? [],
      (theirs as JsonValue[] | undefined) ?? [],
    ]);
    if (!paired) {
      pick(sink, "unkeyed-list", path, "yours", { base, yours, theirs });
      return yours;
    }
    const [B, Y, T] = paired as [
      Map<string, JsonValue>,
      Map<string, JsonValue>,
      Map<string, JsonValue>,
    ];
    return mergeRows(B, Y, T, path, sink);
  }

  if (theirs === undefined) {
    // The update removed what the user changed: keeping it may resurrect a
    // removed item (a view whose source is gone), so the removal is in use
    // and the user's edit is offered back.
    pick(sink, "delete-modify", path, "theirs", { base, yours, theirs });
    return undefined;
  }
  pick(sink, "both-changed", path, "yours", { base, yours, theirs });
  return yours;
}

function mergeRows(
  B: Map<string, JsonValue>,
  Y: Map<string, JsonValue>,
  T: Map<string, JsonValue>,
  path: string[],
  sink: Sink,
): JsonValue[] {
  const rows = new Map<string, JsonValue>();
  for (const key of new Set([...B.keys(), ...Y.keys(), ...T.keys()])) {
    const value = mergeAt(
      B.get(key),
      Y.get(key),
      T.get(key),
      [...path, `[${key}]`],
      sink,
    );
    if (value !== undefined) rows.set(key, value);
  }

  // Order of the rows all three sides hold: did a side reorder them?
  const common = (side: Map<string, JsonValue>) =>
    [...side.keys()].filter((k) => B.has(k) && Y.has(k) && T.has(k));
  const yoursReordered = !eq(common(Y), common(B));
  const theirsReordered = !eq(common(T), common(B));
  if (
    yoursReordered &&
    theirsReordered &&
    !eq(common(Y), common(T)) &&
    path.at(-1) !== USER_ORDER_WINS_KEY
  ) {
    pick(sink, "order", path, "yours", {
      base: [...B.keys()],
      yours: [...Y.keys()],
      theirs: [...T.keys()],
    });
  }

  // The side whose order stands; the other side's additions are placed after
  // their neighbour in that side's order.
  const primary = yoursReordered ? [...Y.keys()] : [...T.keys()];
  const other = yoursReordered ? [...T.keys()] : [...Y.keys()];
  const seq = primary.filter((k) => rows.has(k));
  for (const k of other) {
    if (rows.has(k) && !seq.includes(k)) insertAfterNeighbour(seq, k, other);
  }
  for (const k of rows.keys()) if (!seq.includes(k)) seq.push(k);
  // Rows only the update added, placed among the user's: worth a second look.
  const movable = seq.filter((k) => !Y.has(k));
  if (movable.length > 0 && seq.length > 1) {
    // A placement names rows as the written list keys them (its own key: a
    // header the user gave an id is `id:…` there, though paired by label).
    const own = seq.map((k) => rowKey(rows.get(k)!));
    if (own.includes(null) || new Set(own).size !== own.length)
      throw new Error(
        `[config-v2] merged rows at ${path.join(".")} have no unique key: ${JSON.stringify(own)}`,
      );
    const ownOf = new Map(seq.map((k, i) => [k, own[i]!]));
    sink.placements.push({
      path,
      order: seq.map((k) => ownOf.get(k)!),
      movable: movable.map((k) => ownOf.get(k)!),
    });
  }
  return seq.map((k) => rows.get(k)!);
}

// ── Use both ────────────────────────────────────────────────────────────────

/**
 * The value combining both sides' changes at a pick, when they do not clash
 * — a three-way merge of the value as a sequence: a text's lines, an unkeyed
 * list's rows, a reordered list's row keys. Undefined when the changes touch
 * the same part (or the value is no sequence: a scalar, a removal), so a
 * review offers Use both only where it means something.
 */
export function combineBoth(
  cause: PickCause,
  base: Absent,
  yours: Absent,
  theirs: Absent,
): JsonValue | undefined {
  if (cause === "delete-modify") return undefined;
  if (
    typeof base === "string" &&
    typeof yours === "string" &&
    typeof theirs === "string"
  ) {
    const merged = threeWay(
      base.split("\n"),
      yours.split("\n"),
      theirs.split("\n"),
      (a, b) => a === b,
    );
    return merged === null ? undefined : merged.join("\n");
  }
  if (
    !Array.isArray(yours) ||
    !Array.isArray(theirs) ||
    (base !== undefined && !Array.isArray(base))
  )
    return undefined;
  const merged = threeWay(base ?? [], yours, theirs, eq);
  if (merged === null) return undefined;
  // A row both sides inserted at different places is taken twice: no value
  // holds a row more often than one side did.
  const count = (list: readonly JsonValue[], row: JsonValue) =>
    list.filter((r) => eq(r, row)).length;
  if (
    merged.some(
      (row) =>
        count(merged, row) > Math.max(count(yours, row), count(theirs, row)),
    )
  )
    return undefined;
  if (cause === "order") {
    // Keys, each once: anything else is no order of the list's rows.
    const keys = merged.map(String);
    if (new Set(keys).size !== keys.length) return undefined;
    return keys;
  }
  return merged;
}

/** For each `a[i]`, the index of its partner in `b` (an LCS), else -1. */
function lcsMap<T>(
  a: readonly T[],
  b: readonly T[],
  same: (x: T, y: T) => boolean,
): number[] {
  const n = a.length;
  const m = b.length;
  // len[i][j]: the LCS length of a[i..] and b[j..].
  const len = Array.from({ length: n + 1 }, () =>
    new Array<number>(m + 1).fill(0),
  );
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      len[i]![j] = same(a[i]!, b[j]!)
        ? len[i + 1]![j + 1]! + 1
        : Math.max(len[i + 1]![j]!, len[i]![j + 1]!);
  const out = new Array<number>(n).fill(-1);
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (same(a[i]!, b[j]!)) {
      out[i] = j;
      i++;
      j++;
    } else if (len[i + 1]![j]! >= len[i]![j + 1]!) i++;
    else j++;
  }
  return out;
}

/**
 * The three-way merge of two sequences against their base (diff3): between
 * the base items both sides kept, a stretch only one side changed takes that
 * side, the same change on both is taken once; both changing it differently
 * is a clash — null.
 */
export function threeWay<T>(
  base: readonly T[],
  yours: readonly T[],
  theirs: readonly T[],
  same: (x: T, y: T) => boolean,
): T[] | null {
  const toY = lcsMap(base, yours, same);
  const toT = lcsMap(base, theirs, same);
  const out: T[] = [];
  let [bi, yi, ti] = [0, 0, 0];
  const sameRun = (x: readonly T[], y: readonly T[]) =>
    x.length === y.length && x.every((v, i) => same(v, y[i]!));
  for (let k = 0; k <= base.length; k++) {
    // A stable item (kept by both), or the end.
    const stable = k === base.length || (toY[k]! >= 0 && toT[k]! >= 0);
    if (!stable) continue;
    const yEnd = k === base.length ? yours.length : toY[k]!;
    const tEnd = k === base.length ? theirs.length : toT[k]!;
    const b = base.slice(bi, k);
    const y = yours.slice(yi, yEnd);
    const t = theirs.slice(ti, tEnd);
    if (sameRun(y, b)) out.push(...t);
    else if (sameRun(t, b) || sameRun(y, t)) out.push(...y);
    else return null;
    if (k < base.length) out.push(yours[yEnd]!);
    [bi, yi, ti] = [k + 1, yEnd + 1, tEnd + 1];
  }
  return out;
}
