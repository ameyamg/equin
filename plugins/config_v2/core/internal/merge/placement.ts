import type { FieldsRecord } from "@plugins/fields/core";
import type { JsonValue } from "../types";
import {
  pairRows,
  rowCarriesKey,
  rowKey,
  type ListPlacement,
  type MergePath,
} from "./deep-merge";
import type { ConfigMergeRecord } from "./merge-record";
import { withoutSeededIds } from "./merge-review";

// The placement job's half that needs no I/O: where a placed list sits in a
// document, what the model is asked, and whether its answer may stand.
//
// The model only re-places rows: its answer is a list of row keys, accepted
// only as a permutation of the merge's order that moves nothing but the rows
// the update added (`ListPlacement.movable`) — the user's rows keep their
// relative order. Content is never the model's. Measured on the history
// replay: given the whole document, Sonnet placed new rows better 34 times,
// but undid user deletions, dropped added rows and brought back removed ones
// in 18 cases the deterministic merge got right
// (`research/2026-11-24-global-config-auto-merge.md`).

type Doc = { [key: string]: JsonValue };

/**
 * A merge path that does not fit the document it is read or written in: no
 * list or object where it goes on, a row it names gone, or several rows
 * carrying its key — the document changed since the merge named the path.
 */
export class MergePathError extends Error {
  override name = "MergePathError";
}

function isDoc(v: unknown): v is Doc {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * The row of `rows` carrying `key` (a merge path's or a pick order's key),
 * else -1; several rows carrying it is refused (the key names no one row).
 */
function rowCarrying(rows: readonly JsonValue[], key: string): number {
  return rowIndexToWrite(rows, key);
}

/**
 * `doc` with the rows of the list at `path` in `order` (row keys: each row
 * goes where the first key it carries sits — an `order` pick's side, its
 * keys paired across the merge's sides). A row `order` does not name keeps
 * its place after the row it followed. Throws when no list is there.
 */
export function withRowsOrderedLike(
  doc: Doc,
  path: MergePath,
  order: readonly string[],
): Doc {
  const rows = valueAtMergePath(doc, path);
  if (!Array.isArray(rows))
    throw new MergePathError(`[config-v2] no list at ${path.join(".")}`);
  const rank = (i: number) =>
    order.findIndex((k) => rowCarrying([rows[i]!], k) === 0);
  const ranked = rows
    .map((_, i) => i)
    .filter((i) => rank(i) >= 0)
    .sort((a, b) => rank(a) - rank(b));
  const seq: number[] = [...ranked];
  for (const [i] of rows.entries()) {
    if (rank(i) >= 0) continue;
    const after = i === 0 ? -1 : seq.indexOf(i - 1);
    seq.splice(after + 1, 0, i);
  }
  return withValueAtMergePath(
    doc,
    path,
    seq.map((i) => rows[i]!),
  ) as Doc;
}

/**
 * `withValueAtMergePath`, and when it puts back a list row `doc` no longer
 * holds (a row the update removed, the user's edit restored), the row goes
 * after its nearest preceding neighbour in `like` (the side it comes from)
 * that `doc` still holds — else before its nearest following one, else last.
 */
export function withValueRestoredAtMergePath(
  doc: Doc,
  path: MergePath,
  value: JsonValue | undefined,
  like: JsonValue | undefined,
): Doc {
  const last = path.at(-1);
  const key = last === undefined ? null : rowSegment(last);
  const listPath = path.slice(0, -1);
  const rows = valueAtMergePath(doc, listPath);
  if (
    key === null ||
    value === undefined ||
    !Array.isArray(rows) ||
    rowCarrying(rows, key) >= 0
  )
    return (withValueAtMergePath(doc, path, value) ?? {}) as Doc;
  const source = valueAtMergePath(like, listPath);
  const from = Array.isArray(source) ? source : [];
  const at = rowCarrying(from, key);
  let insert = rows.length;
  const present = (row: JsonValue) => {
    const k = placementRowKey(row);
    return k === null ? -1 : rowCarrying(rows, k);
  };
  if (at >= 0) {
    const before = from
      .slice(0, at)
      .reverse()
      .map(present)
      .find((i) => i >= 0);
    const after = from
      .slice(at + 1)
      .map(present)
      .find((i) => i >= 0);
    if (before !== undefined) insert = before + 1;
    else if (after !== undefined) insert = after;
  }
  const next = [...rows.slice(0, insert), value, ...rows.slice(insert)];
  return (withValueAtMergePath(doc, listPath, next) ?? {}) as Doc;
}

/**
 * A row's key as the merge paired it: `rowKey` with the `auto-<hash>` ids
 * `normalizeCollectionItems` seeds left out (the merge compared rows without
 * them, while a written document carries them).
 */
export function placementRowKey(row: JsonValue): string | null {
  return rowKey(withoutSeededIds(row) as JsonValue);
}

/**
 * Where the row a merge path's `[key]` names sits in `rows`: the row keyed
 * so, else the one row carrying the key (`[label:Views]` is the paired key of
 * a `Views` header one side gave an `id`, `pairRows`). `absent` when no row
 * does, `ambiguous` when several carry it — the path names no one row there
 * (a list edited since the merge).
 */
function rowIndexOf(
  rows: readonly JsonValue[],
  key: string,
): number | "absent" | "ambiguous" {
  const own = rows.findIndex((row) => placementRowKey(row) === key);
  if (own >= 0) return own;
  const carrying = rows.flatMap((row, i) =>
    rowCarriesKey(withoutSeededIds(row) as JsonValue, key) ? [i] : [],
  );
  if (carrying.length > 1) return "ambiguous";
  return carrying[0] ?? "absent";
}

/** `rowIndexOf` for a write: a path naming several rows is refused. */
function rowIndexToWrite(rows: readonly JsonValue[], key: string): number {
  const at = rowIndexOf(rows, key);
  if (at === "ambiguous")
    throw new MergePathError(
      `[config-v2] several rows carry ${key}; the merge path names one`,
    );
  return at === "absent" ? -1 : at;
}

/**
 * `path` re-spelled so its row keys pair the rows of every one of `docs`
 * (`pairRows` over each list on the way): the states of one merge chain
 * pair a row by the key all of them carry, which a single merge's path may
 * not (an origin header that gained an `id` between two updates is
 * `[id:o]` in the second merge, `[label:Views]` against the validated state).
 * A segment no doc's list resolves is kept as it is.
 */
export function alignMergePath(
  path: MergePath,
  docs: readonly (JsonValue | undefined)[],
): MergePath {
  let at: (JsonValue | undefined)[] = [...docs];
  const out: string[] = [];
  for (const segment of path) {
    const key = rowSegment(segment);
    if (key === null) {
      out.push(segment);
      at = at.map((d) => (isDoc(d) ? d[segment] : undefined));
      continue;
    }
    const lists = at.map((d) =>
      Array.isArray(d) ? (withoutSeededIds(d) as JsonValue[]) : null,
    );
    const paired = pairRows(lists.filter((l) => l !== null));
    const maps: (Map<string, JsonValue> | null)[] = [];
    let n = 0;
    for (const l of lists)
      maps.push(l === null || !paired ? null : paired[n++]!);
    let aligned: string | undefined;
    for (const [i, l] of lists.entries()) {
      if (l === null || maps[i] === null) continue;
      const found = rowIndexOf(l, key);
      if (typeof found !== "number") continue;
      for (const [k, row] of maps[i]!) if (row === l[found]) aligned = k;
      if (aligned !== undefined) break;
    }
    if (aligned === undefined) {
      out.push(segment);
      at = at.map((d, i) => {
        if (!Array.isArray(d)) return undefined;
        const found = rowIndexOf(lists[i]!, key);
        return typeof found === "number" ? d[found] : undefined;
      });
      continue;
    }
    out.push(`[${aligned}]`);
    at = maps.map((m) => m?.get(aligned!));
  }
  return out;
}

/** `[id:x]` → `id:x`; null for an object key. */
function rowSegment(segment: string): string | null {
  return segment.startsWith("[") && segment.endsWith("]")
    ? segment.slice(1, -1)
    : null;
}

/**
 * The value at a merge path — object keys, and `[<row key>]` for a list row —
 * or undefined when the document holds nothing there.
 */
export function valueAtMergePath(
  doc: JsonValue | undefined,
  path: MergePath,
): JsonValue | undefined {
  let at: JsonValue | undefined = doc;
  for (const segment of path) {
    const key = rowSegment(segment);
    if (key !== null) {
      if (!Array.isArray(at)) return undefined;
      const i = rowIndexOf(at, key);
      at = typeof i === "number" ? at[i] : undefined;
    } else {
      if (!isDoc(at)) return undefined;
      at = at[segment];
    }
  }
  return at;
}

/**
 * `doc` with `value` at a merge path (undefined removes the key or the row),
 * copy-on-write. A row the list lacks is appended when it is the path's end
 * (and left absent when `value` is undefined); a missing object on the way
 * is created. Throws where the document holds a non-container on the way.
 */
export function withValueAtMergePath(
  doc: JsonValue | undefined,
  path: MergePath,
  value: JsonValue | undefined,
): JsonValue | undefined {
  if (path.length === 0) return value;
  const [segment, ...rest] = path as [string, ...string[]];
  const key = rowSegment(segment);
  if (key !== null) {
    if (doc === undefined && value === undefined) return undefined;
    if (doc !== undefined && !Array.isArray(doc))
      throw new MergePathError(`[config-v2] no list at ${segment}`);
    const rows = doc ?? [];
    const at = rowIndexToWrite(rows, key);
    if (at < 0) {
      if (value === undefined) return rows;
      if (rest.length > 0)
        throw new MergePathError(
          `[config-v2] no row ${key} to set ${rest.join(".")} in`,
        );
      return [...rows, value];
    }
    const next = withValueAtMergePath(rows[at], rest, value);
    return next === undefined
      ? rows.filter((_, i) => i !== at)
      : rows.map((row, i) => (i === at ? next : row));
  }
  // Removing what is not there changes nothing (and invents no object).
  if (value === undefined && (!isDoc(doc) || !(segment in doc))) return doc;
  if (doc !== undefined && !isDoc(doc))
    throw new MergePathError(`[config-v2] no object to set ${segment} in`);
  const out: Doc = { ...(doc ?? {}) };
  const next = withValueAtMergePath(out[segment], rest, value);
  if (next === undefined) delete out[segment];
  else out[segment] = next;
  return out;
}

/**
 * `doc` with the list at `path` in `order` (row keys), copy-on-write. Throws
 * when there is no list there or its rows are not exactly `order`'s — the
 * caller checked the list is the one the merge wrote.
 */
export function withListOrder(
  doc: Doc,
  path: MergePath,
  order: readonly string[],
): Doc {
  const set = (at: JsonValue | undefined, i: number): JsonValue => {
    if (i === path.length) {
      if (!Array.isArray(at))
        throw new MergePathError(`[config-v2] no list at ${path.join(".")}`);
      const byKey = new Map(at.map((row) => [placementRowKey(row), row]));
      if (byKey.size !== order.length || order.some((k) => !byKey.has(k)))
        throw new MergePathError(
          `[config-v2] the list at ${path.join(".")} does not hold the rows ${JSON.stringify(order)}`,
        );
      return order.map((k) => byKey.get(k)!);
    }
    const segment = path[i]!;
    const key = rowSegment(segment);
    if (key !== null) {
      if (!Array.isArray(at))
        throw new MergePathError(
          `[config-v2] no list at ${path.slice(0, i).join(".")}`,
        );
      const target = rowIndexToWrite(at, key);
      if (target < 0)
        throw new MergePathError(
          `[config-v2] no row ${key} at ${path.slice(0, i).join(".")}`,
        );
      return at.map((row, j) => (j === target ? set(row, i + 1) : row));
    }
    if (!isDoc(at))
      throw new MergePathError(
        `[config-v2] no object at ${path.slice(0, i).join(".")}`,
      );
    return { ...at, [segment]: set(at[segment], i + 1) };
  };
  return set(doc, 0) as Doc;
}

export type PlacementCheck =
  | { readonly ok: true; readonly order: string[] }
  | { readonly ok: false; readonly reason: string };

/**
 * Whether `answer` may replace the merge's order of `list`: a list of row
 * keys that is a permutation of `list.order` (every row once, nothing else)
 * and keeps every row the update did not add in its relative order. Anything
 * else is refused with the reason; the merge's order then stands.
 */
export function checkPlacement(
  list: ListPlacement,
  answer: unknown,
): PlacementCheck {
  if (!Array.isArray(answer) || answer.some((k) => typeof k !== "string"))
    return { ok: false, reason: "not a list of row keys" };
  const keys = answer as string[];
  const expected = new Set(list.order);
  const seen = new Set<string>();
  for (const k of keys) {
    if (!expected.has(k)) return { ok: false, reason: `unknown row ${k}` };
    if (seen.has(k)) return { ok: false, reason: `row ${k} twice` };
    seen.add(k);
  }
  const missing = list.order.filter((k) => !seen.has(k));
  if (missing.length > 0)
    return { ok: false, reason: `dropped ${missing.join(", ")}` };
  const movable = new Set(list.movable);
  const fixed = (order: readonly string[]) =>
    order.filter((k) => !movable.has(k));
  if (JSON.stringify(fixed(keys)) !== JSON.stringify(fixed(list.order)))
    return { ok: false, reason: "reordered your rows" };
  return { ok: true, order: keys };
}

/**
 * One placed list's rows on a side, for the prompt: each row named by the
 * key the merge's order names it by — the merged row's own key, for a row the
 * side keys otherwise (a `label:Views` header the user's side gave an `id`).
 */
function rowsAt(
  doc: JsonValue | undefined,
  merged: JsonValue | undefined,
  path: MergePath,
) {
  const list = valueAtMergePath(doc, path);
  if (!Array.isArray(list)) return [];
  const rows = withoutSeededIds(list) as JsonValue[];
  const out = valueAtMergePath(merged, path);
  const paired = Array.isArray(out)
    ? pairRows([rows, withoutSeededIds(out) as JsonValue[]])
    : null;
  return rows.map((row) => {
    let key = placementRowKey(row);
    if (paired)
      for (const [k, r] of paired[0]!)
        if (r === row) {
          const m = paired[1]!.get(k);
          if (m !== undefined) key = placementRowKey(m);
        }
    return { key, row };
  });
}

export const PLACEMENT_SYSTEM = `You place new items in a user's settings list after an app update.
The user had customized a list (YOURS, written against the old defaults BASE). The update shipped new defaults (NEW) that add items. A merge already decided which items the list holds and put each new item after its neighbour; you only decide WHERE the new items go.
Put each new item where the user would most plausibly want it, given how they arranged their list (grouping, order, what sits near what) and where the update put it.
Rules: answer with every key of MERGED exactly once; only the keys listed as "new" may move; every other key keeps its relative order. Never add, drop or rename a key.
Answer with ONLY a JSON array with one entry per list, in the order given, each entry the list's keys in your order. No prose, no code fence.`;

/**
 * The prompt asking for the placement of every list of a record: per list,
 * the field it belongs to (label and description), its rows on each side
 * (keys and content), the merge's order and which keys are new.
 */
export function placementPrompt(
  record: ConfigMergeRecord,
  lists: readonly ListPlacement[],
  fields: FieldsRecord,
): string {
  const { base, theirs } = record.inputs;
  const yours = { ...base, ...record.inputs.yours } as JsonValue;
  const show = (v: unknown) => JSON.stringify(v);
  return lists
    .map((list, i) => {
      const meta = fields[list.path[0]!]?.meta;
      const doc = [meta?.label, meta?.description].filter(Boolean).join(" — ");
      const side = (name: string, doc: JsonValue | undefined) =>
        `${name}:\n${rowsAt(doc, record.result as JsonValue, list.path)
          .map((r) => `  ${r.key} ${show(r.row)}`)
          .join("\n")}`;
      return [
        `LIST ${i + 1}: ${list.path.join(".")}${doc ? ` (${doc})` : ""}`,
        side("BASE", base as JsonValue),
        side("YOURS", yours),
        side("NEW", theirs as JsonValue),
        `MERGED (the merge's order): ${show(list.order)}`,
        `New keys you may move: ${show(list.movable)}`,
      ].join("\n");
    })
    .join("\n\n");
}

/**
 * The model's answer as one entry per list: `undefined` for a list it gave
 * nothing for, else what it answered (checked per list by the registry,
 * `checkPlacement`). A single list answered as a bare array of keys is that
 * list's answer. Null when the text is not a JSON array.
 */
export function parsePlacementAnswer(
  text: string,
  listCount: number,
): unknown[] | null {
  const body = text
    .trim()
    .replace(/^```(?:json)?\s*/, "")
    .replace(/\s*```$/, "");
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch (err) {
    if (err instanceof SyntaxError) return null;
    throw err;
  }
  if (!Array.isArray(parsed)) return null;
  // One list answered as its keys alone, without the outer array.
  if (
    listCount === 1 &&
    parsed.length > 0 &&
    parsed.every((k) => typeof k === "string")
  )
    return [parsed];
  return Array.from({ length: listCount }, (_, i) => parsed[i]);
}
