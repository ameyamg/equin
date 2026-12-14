import { canonicalJson } from "@plugins/network/plugins/live/plugins/canonical-params/core";

// A version stored as what changed since the version before it. A snapshot
// is an object; a source names which of its members are lists of records
// and which fields key a record (`HistorySource.keyedMembers`). A delta then
// holds the records that changed — each WHOLE, in the snapshot's own shape —
// the keys of the ones removed, and every other member that changed, whole.
// So storing a version costs what the edit changed, not the entity's size,
// and a record in a delta is the same JSON as a record in a full snapshot
// (a data migration that rewrites records rewrites both the same way).

/** Which members of a snapshot are lists of records, and the fields that key one. */
export type KeyedMembers = Readonly<Record<string, readonly string[]>>;

/** One keyed member's change. */
export interface MemberDelta {
  /** The fields that key a record (the source's declaration when written). */
  key: string[];
  /** Records added or changed, whole; a new one goes after the kept ones. */
  upsert?: unknown[];
  /** Keys of the records removed. */
  remove?: string[];
  /** Every key in order — only when the order is not the one the rest implies. */
  order?: string[];
}

/** What turns the version before into this one. */
export interface SnapshotDelta {
  /** Members (not keyed, or not a list on one side) replaced or added, whole. */
  set?: Record<string, unknown>;
  /** Members removed. */
  unset?: string[];
  /** Keyed members' changes, by member. */
  rows?: Record<string, MemberDelta>;
}

type Obj = Record<string, unknown>;

function isObject(v: unknown): v is Obj {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function keyOf(
  item: unknown,
  fields: readonly string[],
  member: string,
): string {
  if (!isObject(item))
    throw new Error(
      `history: a record of keyed member "${member}" is not an object`,
    );
  const parts = fields.map((f) => {
    const v = item[f];
    if (typeof v !== "string" && typeof v !== "number")
      throw new Error(
        `history: a record of keyed member "${member}" has no string or number "${f}"`,
      );
    return v;
  });
  return parts.length === 1 ? String(parts[0]) : JSON.stringify(parts);
}

function index(
  list: readonly unknown[],
  fields: readonly string[],
  member: string,
): Map<string, unknown> {
  const out = new Map<string, unknown>();
  for (const item of list) {
    const k = keyOf(item, fields, member);
    if (out.has(k))
      throw new Error(
        `history: keyed member "${member}" holds two records keyed ${k}`,
      );
    out.set(k, item);
  }
  return out;
}

const same = (a: unknown, b: unknown) => canonicalJson(a) === canonicalJson(b);

/**
 * The delta that turns `prev` into `next`, or null when there is no delta
 * to take (either is not an object): the caller stores `next` whole.
 * `applySnapshotDelta(prev, delta)` equals `next` as JSON. A delta names its
 * own key fields, so applying it needs no source.
 */
export function diffSnapshot(
  prev: unknown,
  next: unknown,
  keyed: KeyedMembers,
): SnapshotDelta | null {
  if (!isObject(prev) || !isObject(next)) return null;
  const delta: SnapshotDelta = {};
  const set: Obj = {};
  const unset: string[] = [];
  const rows: Record<string, MemberDelta> = {};
  for (const k of Object.keys(prev))
    if (next[k] === undefined && prev[k] !== undefined) unset.push(k);
  for (const [k, v] of Object.entries(next)) {
    if (v === undefined) continue;
    const before = prev[k];
    const fields = keyed[k];
    if (fields !== undefined && Array.isArray(before) && Array.isArray(v)) {
      const m = diffMember(before, v, fields, k);
      if (m !== null) rows[k] = m;
      continue;
    }
    if (before === undefined || !same(before, v)) set[k] = v;
  }
  if (Object.keys(set).length > 0) delta.set = set;
  if (unset.length > 0) delta.unset = unset;
  if (Object.keys(rows).length > 0) delta.rows = rows;
  return delta;
}

function diffMember(
  prev: readonly unknown[],
  next: readonly unknown[],
  fields: readonly string[],
  member: string,
): MemberDelta | null {
  const before = index(prev, fields, member);
  const after = index(next, fields, member);
  const upsert: unknown[] = [];
  const remove: string[] = [];
  for (const k of before.keys()) if (!after.has(k)) remove.push(k);
  for (const [k, item] of after) {
    const was = before.get(k);
    if (was === undefined || !same(was, item)) upsert.push(item);
  }
  const implied = impliedOrder(
    [...before.keys()],
    remove,
    upsert.map((u) => keyOf(u, fields, member)),
  );
  const actual = [...after.keys()];
  const m: MemberDelta = { key: [...fields] };
  if (upsert.length > 0) m.upsert = upsert;
  if (remove.length > 0) m.remove = remove;
  if (!sameOrder(implied, actual)) m.order = actual;
  return m.upsert === undefined &&
    m.remove === undefined &&
    m.order === undefined
    ? null
    : m;
}

/** The order a member's keys take after a delta: kept ones in place, new ones appended. */
function impliedOrder(
  before: readonly string[],
  remove: readonly string[],
  upserted: readonly string[],
): string[] {
  const gone = new Set(remove);
  const kept = before.filter((k) => !gone.has(k));
  const had = new Set(kept);
  return [...kept, ...upserted.filter((k) => !had.has(k))];
}

function sameOrder(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((k, i) => k === b[i]);
}

/** `base` with `delta` applied. `base` is not mutated. */
export function applySnapshotDelta(base: unknown, delta: SnapshotDelta): Obj {
  if (!isObject(base))
    throw new Error("history: a delta's base version is not an object");
  const out: Obj = { ...base };
  for (const k of delta.unset ?? []) delete out[k];
  for (const [member, m] of Object.entries(delta.rows ?? {})) {
    const fields = m.key;
    const list = out[member];
    if (!Array.isArray(list))
      throw new Error(
        `history: a delta changes records of "${member}", which its base holds no list of`,
      );
    const items = index(list, fields, member);
    for (const k of m.remove ?? []) {
      if (!items.delete(k))
        throw new Error(
          `history: a delta removes record ${k} of "${member}", which its base has not`,
        );
    }
    for (const item of m.upsert ?? [])
      items.set(keyOf(item, fields, member), item);
    let result = [...items.values()];
    if (m.order !== undefined) {
      if (m.order.length !== items.size)
        throw new Error(
          `history: a delta orders ${m.order.length} records of "${member}", the version holds ${items.size}`,
        );
      result = m.order.map((k) => {
        const item = items.get(k);
        if (item === undefined)
          throw new Error(
            `history: a delta orders record ${k} of "${member}", which the version has not`,
          );
        return item;
      });
    }
    out[member] = result;
  }
  for (const [k, v] of Object.entries(delta.set ?? {})) out[k] = v;
  return out;
}
