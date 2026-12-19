import { diffArrays } from "diff";
import type { FieldDef, FieldsRecord } from "@plugins/fields/core";
import { isListFieldDef } from "@plugins/fields/plugins/list/plugins/config/core";
import { isObjectFieldDef } from "@plugins/fields/plugins/object/plugins/config/core";
import {
  pairRows,
  pickChosen,
  pickInUse,
  type PickCause,
  type PickSide,
  valueAtMergePath,
  withValueAtMergePath,
  withoutSeededIds,
  type ConfigMergeRecord,
  type JsonValue,
  type MergePath,
} from "@plugins/config_v2/core";

/**
 * The developer review of one automatic merge as a JSON-aware three-way
 * merge (proto-1797676173-tc3fpv): Yours | Merged | The update's, each the
 * value itself and each highlighted against the common origin (which the
 * review may add as a column on the left). Rows line up by JSON node, never by text —
 * object keys, and list rows paired exactly as the merge engine pairs them
 * (`pairRows`: by the key every side's version of a row carries). A row only
 * moved shows once, marked moved; a field the update renamed
 * (`removed-renamed`) shows once, its key changed. String leaves get a word
 * diff; multi-line strings a line diff with a word diff inside each changed
 * line. Pure: `prepareReviewDiff` (record, fields) → tree, `reviewDiffRows`
 * (tree, columns, open) → rows.
 */

/**
 * The four documents of a merge: `b` the old default, `y` yours before the
 * merge (the override over its base, as the merge read it), `t` the update's
 * new default, `r` what the merge (and any review choice since) wrote.
 */
export type ReviewSide = "b" | "y" | "t" | "r";
const SIDES: readonly ReviewSide[] = ["b", "y", "t", "r"];

/**
 * How a column colours what it holds that the common origin lacks: yours,
 * the merge's result, the update's. The origin column marks nothing.
 */
export type ReviewRole = "mine" | "merged" | "theirs" | "origin";

/** One column: the side it shows, the side it is diffed against, its role. */
export interface ReviewColumn {
  side: ReviewSide;
  vs: ReviewSide;
  role: ReviewRole;
}

/**
 * The standard three-way merge: yours, the merge's result (what you use
 * now) and the update's new default, each against the common origin — so
 * each side's own edit shows in its colour, and an edit on both is the
 * conflict.
 */
export const MERGE_COLUMNS: readonly ReviewColumn[] = [
  { side: "y", vs: "b", role: "mine" },
  { side: "r", vs: "b", role: "merged" },
  { side: "t", vs: "b", role: "theirs" },
];
/** The common origin (the old default) as a column on the left. */
export const ORIGIN_COLUMN: ReviewColumn = {
  side: "b",
  vs: "b",
  role: "origin",
};

/** The review's columns, with or without the common origin. */
export function reviewColumns(showOrigin: boolean): readonly ReviewColumn[] {
  return showOrigin ? [ORIGIN_COLUMN, ...MERGE_COLUMNS] : MERGE_COLUMNS;
}

/**
 * A value the merge could not decide and picked provisionally (a `picked`
 * decision): what it is, which side is in force now (`pickInUse`), whether
 * a review chose it (`chosen` — else the merge's pick stands "for now"), and
 * whether both changes combine (`canBoth`: the decision has a `both` value).
 */
export interface ReviewConflict {
  path: MergePath;
  cause: PickCause;
  inUse: PickSide;
  chosen: boolean;
  canBoth: boolean;
}

/**
 * One of the two attention states: a conflict (a provisional pick), or the
 * update dropped a value of the user's that the config no longer has
 * (`dropped`, with its reason).
 */
export type ReviewAttention =
  | ({ kind: "conflict" } & ReviewConflict)
  | { kind: "dropped"; reason: string | undefined };

export interface ReviewNode {
  id: string;
  path: string[];
  /** The object key, or the `[row key]` segment of a list row. */
  key: string | undefined;
  /** The key the field had before a rename (on the `b` and `y` sides). */
  fromKey: string | undefined;
  /** The descriptor's declared label of this field, when it has one. */
  label: string | undefined;
  vals: Record<ReviewSide, unknown>;
  kind: "obj" | "list" | "leaf" | "text";
  children: ReviewNode[];
  /** A list's row keys per side, in that side's order. */
  orders: Partial<Record<ReviewSide, string[]>>;
  /** Set on a list row: its key. */
  rowKey: string | undefined;
  attn: ReviewAttention | undefined;
  hasAttn: boolean;
}

export interface PreparedReview {
  tree: ReviewNode;
  /**
   * How many conflicts are still on the merge's provisional pick (`open`),
   * how many a review chose (`chosen`), and how many of the user's values
   * were dropped.
   */
  counts: { open: number; chosen: number; dropped: number };
}

type Doc = Record<string, unknown>;
const isObj = (v: unknown): v is Doc =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const pid = (path: readonly string[]): string => path.join("\u0001");

/** One field's children fields: an object's sub-fields, a list's item fields. */
function childFields(def: FieldDef | undefined): FieldsRecord | undefined {
  if (def === undefined) return undefined;
  if (isListFieldDef(def)) return def.itemFields;
  if (isObjectFieldDef(def)) return def.subFields;
  return undefined;
}

/** What an absent key reads as: the field's default (a schema backfills it). */
function defaultOf(def: FieldDef | undefined): { value: unknown } | null {
  if (def === undefined || def.defaultless) return null;
  return { value: withoutSeededIds(def.defaultValue) };
}

const asDoc = (v: unknown): JsonValue | undefined => v as JsonValue | undefined;

/**
 * The four sides of a record, renames moved into place, attention marks set,
 * as a tree over every key and row any side holds. `fields` are the
 * descriptor's (labels, defaults, nesting); a key it no longer declares shows
 * as itself.
 */
export function prepareReviewDiff(
  record: ConfigMergeRecord,
  fields: FieldsRecord,
): PreparedReview {
  const { inputs } = record;
  let b = asDoc(withoutSeededIds(inputs.base));
  let y = asDoc(withoutSeededIds({ ...inputs.base, ...inputs.yours }));
  const t = asDoc(withoutSeededIds(inputs.theirs));
  const r = asDoc(withoutSeededIds(record.result));
  const renames = new Map<string, string>();
  const attn = new Map<string, ReviewAttention>();
  for (const d of record.decisions) {
    if (d.kind === "removed-renamed") {
      b = withValueAtMergePath(
        withValueAtMergePath(b, d.to, valueAtMergePath(b, d.path)),
        d.path,
        undefined,
      );
      y = withValueAtMergePath(
        withValueAtMergePath(y, d.to, valueAtMergePath(y, d.path)),
        d.path,
        undefined,
      );
      renames.set(pid(d.to), d.path.at(-1)!);
    } else if (d.kind === "removed-dropped") {
      attn.set(pid(d.path), { kind: "dropped", reason: d.reason });
    } else {
      attn.set(pid(d.path), {
        kind: "conflict",
        ...reviewConflict(record, d),
      });
    }
  }
  const tree = build({ b, y, t, r }, fields, undefined, [], {
    renames,
    attn,
  });
  const marks = [...attn.values()];
  return {
    tree,
    counts: {
      open: marks.filter((a) => a.kind === "conflict" && !a.chosen).length,
      chosen: marks.filter((a) => a.kind === "conflict" && a.chosen).length,
      dropped: marks.filter((a) => a.kind === "dropped").length,
    },
  };
}

/** A pick as the review shows it (`pickInUse`, `pickChosen`: core). */
function reviewConflict(
  record: ConfigMergeRecord,
  d: Extract<ConfigMergeRecord["decisions"][number], { kind: "picked" }>,
): ReviewConflict {
  return {
    path: d.path,
    cause: d.cause,
    inUse: pickInUse(record, d),
    chosen: pickChosen(record, d),
    canBoth: d.both !== undefined,
  };
}

interface BuildCtx {
  renames: Map<string, string>;
  attn: Map<string, ReviewAttention>;
}

function build(
  vals: Record<ReviewSide, unknown>,
  fields: FieldsRecord | undefined,
  def: FieldDef | undefined,
  path: string[],
  ctx: BuildCtx,
): ReviewNode {
  const id = pid(path);
  const node: ReviewNode = {
    id,
    path,
    key: path.at(-1),
    fromKey: ctx.renames.get(id),
    label: def?.meta.label,
    vals,
    kind: "leaf",
    children: [],
    orders: {},
    rowKey: undefined,
    attn: ctx.attn.get(id),
    hasAttn: false,
  };
  const present = SIDES.filter((s) => vals[s] !== undefined);
  const all = (f: (v: unknown) => boolean) =>
    present.length > 0 && present.every((s) => f(vals[s]));
  if (all(isObj)) {
    node.kind = "obj";
    const keys: string[] = [];
    for (const s of ["r", "y", "t", "b"] as const) {
      const v = vals[s];
      if (isObj(v))
        for (const k of Object.keys(v)) if (!keys.includes(k)) keys.push(k);
    }
    node.children = keys.map((k) => {
      const fd = fields?.[k];
      const cv = {} as Record<ReviewSide, unknown>;
      for (const s of SIDES) {
        const v = vals[s];
        cv[s] = isObj(v) ? v[k] : undefined;
      }
      // A value equal to the field's default is no change: an absent key
      // reads as the default wherever another side holds the field — on the
      // update's side only (the new default and the result), whose code
      // declares it. The old default and yours were written against the old
      // code: a key absent there (yours is completed from the old default)
      // is a field the update added, and must read as added, not as already
      // holding the new default.
      const fallback = defaultOf(fd);
      if (fallback !== null && SIDES.some((s) => cv[s] !== undefined))
        for (const s of ["t", "r"] as const)
          if (isObj(vals[s]) && cv[s] === undefined) cv[s] = fallback.value;
      return build(cv, childFields(fd), fd, [...path, k], ctx);
    });
  } else if (all(Array.isArray)) {
    node.kind = "list";
    const listed = SIDES.filter((s) => Array.isArray(vals[s]));
    const paired = pairRows(listed.map((s) => vals[s] as JsonValue[]));
    const maps: Partial<Record<ReviewSide, Map<string, unknown>>> = {};
    for (const [i, s] of listed.entries())
      maps[s] = paired
        ? paired[i]!
        : // A list the merge could not key pairs its rows by position.
          new Map((vals[s] as unknown[]).map((row, at) => [`#${at}`, row]));
    // Rows in the result's order; a row the result lacks sits after its
    // nearest preceding neighbour from the side that has it.
    const seq: string[] = [];
    for (const s of ["r", "y", "t", "b"] as const) {
      const m = maps[s];
      if (!m) continue;
      const order = [...m.keys()];
      order.forEach((k, at) => {
        if (seq.includes(k)) return;
        let i = -1;
        for (let j = at - 1; j >= 0 && i < 0; j--) i = seq.indexOf(order[j]!);
        seq.splice(i + 1, 0, k);
      });
    }
    for (const s of SIDES) {
      const m = maps[s];
      if (m) node.orders[s] = [...m.keys()];
    }
    node.children = seq.map((k) => {
      const cv = {} as Record<ReviewSide, unknown>;
      for (const s of SIDES) cv[s] = maps[s]?.get(k);
      const child = build(cv, fields, undefined, [...path, `[${k}]`], ctx);
      child.rowKey = k;
      return child;
    });
  } else if (
    present.some((s) => {
      const v = vals[s];
      return typeof v === "string" && v.includes("\n");
    })
  ) {
    node.kind = "text";
  }
  node.hasAttn =
    node.attn !== undefined || node.children.some((c) => c.hasAttn);
  return node;
}

// ---- text diff -------------------------------------------------------------

type Op = ["=" | "+" | "-", number, number];

/** The edit script turning `a` into `b`: `=` kept, `+` b's, `-` a's (indices into each). */
function lcsOps<T>(a: readonly T[], b: readonly T[]): Op[] {
  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  for (const change of diffArrays([...a], [...b])) {
    for (let n = 0; n < change.value.length; n++) {
      if (change.added) ops.push(["+", i, j++]);
      else if (change.removed) ops.push(["-", i++, j]);
      else ops.push(["=", i++, j++]);
    }
  }
  return ops;
}

const tokens = (s: string): string[] =>
  s.match(/[A-Za-z0-9_]+|\s+|[^A-Za-z0-9_\s]/g) ?? [];

/** One run of text in a cell: a key, faint preview text, or a marked change. */
export interface ReviewSeg {
  t: string;
  hl?: ReviewRole;
  key?: boolean;
  faint?: boolean;
}

/**
 * `text` split into segments, those absent from `other` marked `hl`. A line
 * that shares little with its pair is marked whole: fragments of a rewrite
 * read worse than the rewrite.
 */
function wordSegs(
  text: string,
  other: string | undefined,
  hl: ReviewRole,
): ReviewSeg[] {
  if (other === undefined) return [{ t: text, hl }];
  if (text === other) return [{ t: text }];
  const a = tokens(other);
  const b = tokens(text);
  const ops = lcsOps(a, b);
  const same = ops
    .filter((o) => o[0] === "=")
    .reduce((n, o) => n + b[o[2]]!.length, 0);
  if (same < 0.35 * Math.max(text.length, other.length))
    return [{ t: text, hl }];
  const segs: ReviewSeg[] = [];
  for (const [op, , j] of ops) {
    if (op === "-") continue;
    const mark = op === "+" ? hl : undefined;
    const last = segs.at(-1);
    if (last && last.hl === mark) last.t += b[j];
    else segs.push(mark ? { t: b[j]!, hl: mark } : { t: b[j]! });
  }
  // A whitespace-only island between two marks reads as one change.
  for (let k = 1; k < segs.length - 1; k++)
    if (
      !segs[k]!.hl &&
      /^\s+$/.test(segs[k]!.t) &&
      segs[k - 1]!.hl &&
      segs[k + 1]!.hl
    )
      segs[k]!.hl = hl;
  return segs;
}

/** Likeness of two lines: the share of their characters in common tokens. */
function likeness(a: string, b: string): number {
  if (a === b) return 1;
  const x = tokens(a);
  const y = tokens(b);
  const same = lcsOps(x, y)
    .filter((o) => o[0] === "=")
    .reduce((n, o) => n + y[o[2]]!.length, 0);
  return (2 * same) / Math.max(1, a.length + b.length);
}

/**
 * Pair `other` lines with `anchor` lines, in order, maximizing likeness
 * (pairs below 0.4 are not pairs): `match[i]` is anchor line i's partner,
 * `before[i]` the unpaired lines that come before it (`before[n]`: at the end)
 * — and after any unpaired anchor line before it.
 */
function pairLines(anchor: string[], other: string[]) {
  const n = anchor.length;
  const m = other.length;
  const sim = anchor.map((a) => other.map((o) => likeness(a, o)));
  const dp = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i]![j] = Math.max(
        dp[i + 1]![j]!,
        dp[i]![j + 1]!,
        sim[i]![j]! >= 0.4 ? sim[i]![j]! + dp[i + 1]![j + 1]! : -1,
      );
  const match: (string | undefined)[] = new Array<string | undefined>(n).fill(
    undefined,
  );
  const before: string[][] = Array.from({ length: n + 1 }, () => []);
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (
      i < n &&
      j < m &&
      sim[i]![j]! >= 0.4 &&
      dp[i]![j] === sim[i]![j]! + dp[i + 1]![j + 1]!
    ) {
      match[i] = other[j];
      i++;
      j++;
    } else if (i < n && (j === m || dp[i]![j] === dp[i + 1]![j])) {
      // An anchor line left unpaired goes first, so every column puts its
      // own extra lines in the same gap (after it) and they pair there.
      i++;
    } else {
      before[i]!.push(other[j]!);
      j++;
    }
  }
  return { match, before };
}

/**
 * Lines several columns hold in one gap of the anchor, as rows: each column's
 * lines paired with the rows so far by likeness (`pairLines`), the columns
 * taken in `order` (the origin first, so each side pairs with the line it
 * changed), the rest inserted where they fall. A row is keyed for pairing by
 * the line of the first column in `order` that has one.
 */
function alignGap(
  gaps: readonly string[][],
  order: readonly number[],
): (string | undefined)[][] {
  let rows: (string | undefined)[][] = [];
  for (const ci of order) {
    const gap = gaps[ci]!;
    if (gap.length === 0) continue;
    const keys = rows.map((r) =>
      order.map((o) => r[o]).find((l) => l !== undefined)!,
    );
    const { match, before } = pairLines(keys, gap);
    const only = (line: string) => {
      const row = new Array<string | undefined>(gaps.length).fill(undefined);
      row[ci] = line;
      return row;
    };
    const next: (string | undefined)[][] = [];
    rows.forEach((row, k) => {
      next.push(...before[k]!.map(only));
      next.push(
        match[k] === undefined
          ? row
          : row.map((l, cj) => (cj === ci ? match[k] : l)),
      );
    });
    next.push(...before[rows.length]!.map(only));
    rows = next;
  }
  return rows;
}

// ---- rows ------------------------------------------------------------------

/** One cell of a row: nothing on this side, a blank line, a note, or a value. */
export type ReviewCell =
  | { kind: "absent" }
  | { kind: "gap" }
  | { kind: "note"; text: string }
  | {
      kind: "value";
      segs: ReviewSeg[];
      tint?: ReviewRole;
      /**
       * A list row whose place differs from the compared column's. Rows are
       * drawn in one shared order so they line up, so this is where the row
       * really sits on this side: after the row `after` (its text), or first.
       */
      moved?: { after: string | null };
    };

export type ReviewRow =
  | {
      kind: "line";
      /** Stable across folds and column switches: the node, and which of its rows. */
      key: string;
      depth: number;
      cells: ReviewCell[];
      /** The node this row opens and closes, when it folds. */
      toggle?: { id: string; open: boolean };
      /** The descriptor's label of the field the row starts. */
      label?: string;
      /** A dropped value's row: the update dropped it, the note says why. */
      dropped?: boolean;
      /** A line of a multi-line string. */
      text?: boolean;
      /** A row of a conflict's value, under its head; the last one ends it. */
      conflictRow?: boolean;
      conflictEnd?: boolean;
    }
  | {
      /**
       * Heads a conflict: what it is (`label`, the cause) and where it
       * stands; under each column, that column's pick. The conflict's value
       * is the rows right below, drawn like any other.
       */
      kind: "conflict";
      key: string;
      depth: number;
      label: string;
      conflict: ReviewConflict;
    };

/**
 * Whether a node is drawn open: `auto` is the default — open when it
 * changed or holds an attention state, folded (with a preview) when not.
 */
export type ReviewOpen = (id: string, auto: boolean) => boolean;

const canon = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(canon)
    : isObj(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, canon(v[k])]),
        )
      : v;
const ck = (v: unknown) => (v === undefined ? "∅" : JSON.stringify(canon(v)));
const eq = (a: unknown, b: unknown) => ck(a) === ck(b);
const fmt = (v: unknown) => JSON.stringify(v);

/**
 * Whether a node differs between the columns or from what they are
 * highlighted against (the origin): a change both sides made alike is a
 * change, though the three columns agree.
 */
const differs = (node: ReviewNode, cols: readonly ReviewColumn[]) => {
  const sides = [...new Set(cols.flatMap((c) => [c.side, c.vs]))];
  return sides.some((s) => !eq(node.vals[s], node.vals[sides[0]!]));
};

/** Whether a node starts open: it changed, or holds an attention state. */
export function startsOpen(
  node: ReviewNode,
  cols: readonly ReviewColumn[],
): boolean {
  return differs(node, cols) || node.hasAttn;
}

function preview(v: unknown): string {
  if (Array.isArray(v))
    return `[ ${v.length} ${v.length === 1 ? "item" : "items"} ]`;
  const doc = v as Doc;
  const parts: string[] = [];
  for (const [k, x] of Object.entries(doc)) {
    if (isObj(x) || Array.isArray(x)) continue;
    const s =
      typeof x === "string" && x.length > 28
        ? fmt(x.slice(0, 26) + "…")
        : fmt(x);
    parts.push(`${k}: ${s}`);
    if (parts.length === 2) break;
  }
  const n = Object.keys(doc).length;
  return parts.length
    ? `{ ${parts.join(", ")}${n > parts.length ? ", …" : ""} }`
    : `{ ${n} keys }`;
}

/** A list row as one short line of text: a string as itself, else its preview. */
function rowText(v: unknown): string {
  return isObj(v) || Array.isArray(v) ? preview(v) : fmt(v);
}

/** Rows whose relative order differs between two sides (not on their LCS). */
function movedKeys(
  node: ReviewNode,
  s: ReviewSide,
  vs: ReviewSide,
): Set<string> {
  const a = node.orders[s];
  const o = node.orders[vs];
  if (!a || !o) return new Set();
  const ca = a.filter((k) => o.includes(k));
  const co = o.filter((k) => a.includes(k));
  const keep = new Set(
    lcsOps(co, ca)
      .filter((x) => x[0] === "=")
      .map((x) => co[x[1]]),
  );
  return new Set(ca.filter((k) => !keep.has(k)));
}

/**
 * The rows of the diff, every node drawn (no "N unchanged" placeholder): a
 * folded node is one row with a preview, an open one its key row, its
 * children and its closing bracket. A conflict is its value's own rows under
 * a conflict head — never a second copy of the value.
 */
export function reviewDiffRows(
  prepared: PreparedReview,
  cols: readonly ReviewColumn[],
  open: ReviewOpen,
): ReviewRow[] {
  const out: ReviewRow[] = [];
  for (const child of prepared.tree.children)
    emit(child, cols, open, 0, out, false);
  return out;
}

/** What a conflict is about, in words: a row's label, the field's, else its path. */
function conflictLabel(node: ReviewNode): string {
  for (const s of ["y", "r", "t", "b"] as const) {
    const v = node.vals[s];
    if (!isObj(v)) continue;
    // A row names itself by its label, or its name (a saved view).
    const name =
      typeof v.label === "string"
        ? v.label
        : typeof v.name === "string"
          ? v.name
          : undefined;
    if (name !== undefined)
      return typeof v.type === "string" ? `${name} ${v.type}` : name;
  }
  if (node.label !== undefined) return node.label;
  // A row by its key (`[id:needs]` → needs).
  const names = node.path.map(
    (p) => /^\[(?:[a-z]+:)?(.*)\]$/.exec(p)?.[1] ?? p,
  );
  return names.length > 0 ? names.join(" › ") : "value";
}

function keySegs(
  node: ReviewNode,
  col: ReviewColumn,
  inList: boolean,
): ReviewSeg[] {
  if (inList || node.key === undefined) return [];
  const k = (s: ReviewSide) =>
    node.fromKey !== undefined && (s === "y" || s === "b")
      ? node.fromKey
      : node.key!;
  const mine = k(col.side);
  const theirs = k(col.vs);
  return [
    mine !== theirs
      ? { t: mine, hl: col.role, key: true }
      : { t: mine, key: true },
    { t: ": " },
  ];
}

type LineRow = Extract<ReviewRow, { kind: "line" }>;

function emit(
  node: ReviewNode,
  cols: readonly ReviewColumn[],
  open: ReviewOpen,
  depth: number,
  out: ReviewRow[],
  inList: boolean,
): void {
  const attn = node.attn;
  // A conflict: its head, then the value's own rows, marked as its rows.
  if (attn?.kind === "conflict") {
    out.push({
      kind: "conflict",
      key: `${node.id}\u0003x`,
      depth,
      label: conflictLabel(node),
      conflict: attn,
    });
    const from = out.length;
    emitNode(node, cols, open, depth, out, inList);
    // A conflict nested inside (a row pick in a reordered list) ends with
    // this one: only the outer conflict's last row draws the end rule.
    for (let k = from; k < out.length; k++) {
      const row = out[k]!;
      if (row.kind !== "line") continue;
      row.conflictRow = true;
      delete row.conflictEnd;
    }
    const last = out.at(-1);
    if (last?.kind === "line") last.conflictEnd = true;
    return;
  }
  emitNode(node, cols, open, depth, out, inList);
}

function emitNode(
  node: ReviewNode,
  cols: readonly ReviewColumn[],
  open: ReviewOpen,
  depth: number,
  out: ReviewRow[],
  inList: boolean,
): void {
  const val = (s: ReviewSide) => node.vals[s];
  const attn = node.attn;
  const fid = node.id;
  const base: Omit<LineRow, "cells"> = {
    kind: "line",
    key: `${fid}\u0003h`,
    depth,
    ...(attn?.kind === "dropped" ? { dropped: true } : {}),
    ...(node.label !== undefined && !inList ? { label: node.label } : {}),
  };
  // The first row of a node: its key, then its value or its opening bracket.
  // A cell is tinted when it shows a change: a marked part, a value the
  // other column lacks, or (folded) a subtree that differs.
  const head = (
    render: (col: ReviewColumn, v: unknown) => ReviewSeg[],
    folded: boolean,
  ): ReviewCell[] =>
    cols.map((col) => {
      const v = val(col.side);
      if (v === undefined) {
        if (attn?.kind === "dropped" && col.side === "r")
          return {
            kind: "note",
            text: attn.reason
              ? `Dropped — ${attn.reason}`
              : "Dropped: the config no longer has this field",
          };
        return { kind: "absent" };
      }
      const segs = [...keySegs(node, col, inList), ...render(col, v)];
      // The origin column is what the others are compared with: no marks.
      if (col.side === col.vs) return { kind: "value", segs };
      const changed =
        segs.some((s) => s.hl) ||
        val(col.vs) === undefined ||
        (folded && !eq(v, val(col.vs)));
      return changed
        ? { kind: "value", segs, tint: col.role }
        : { kind: "value", segs };
    });

  if (node.kind === "leaf") {
    out.push({
      ...base,
      cells: head((col, v) => {
        const other = val(col.vs);
        return wordSegs(
          fmt(v),
          other === undefined ? undefined : fmt(other),
          col.role,
        );
      }, false),
    });
  } else if (node.kind === "text") {
    emitText(node, cols, open, depth, out, base, head);
  } else {
    const isOpen = open(fid, startsOpen(node, cols));
    const [o, c] = node.kind === "obj" ? ["{", "}"] : ["[", "]"];
    if (!isOpen) {
      out.push({
        ...base,
        toggle: { id: fid, open: false },
        cells: head((_, v) => [{ t: preview(v), faint: true }], true),
      });
    } else {
      out.push({
        ...base,
        toggle: { id: fid, open: true },
        cells: head(() => [{ t: o! }], false),
      });
      const mv: Partial<Record<ReviewSide, Set<string>>> = {};
      if (node.kind === "list")
        for (const col of cols)
          mv[col.side] = movedKeys(node, col.side, col.vs);
      for (const k of node.children) {
        const at = out.length;
        emit(k, cols, open, depth + 1, out, node.kind === "list");
        // A conflict's value row follows its head.
        const first = out[at]?.kind === "conflict" ? out[at + 1] : out[at];
        if (node.kind === "list" && first?.kind === "line")
          first.cells.forEach((cell, i) => {
            const col = cols[i]!;
            if (cell.kind !== "value" || !mv[col.side]?.has(k.rowKey!)) return;
            // A move is a change: tinted like one, not only marked.
            const order = node.orders[col.side]!;
            const at = order.indexOf(k.rowKey!);
            const prev = node.children.find((c) => c.rowKey === order[at - 1]);
            cell.moved = {
              after: prev === undefined ? null : rowText(prev.vals[col.side]),
            };
            cell.tint = col.role;
          });
      }
      out.push({
        kind: "line",
        key: `${fid}\u0003c`,
        depth,
        cells: cols.map((col) =>
          val(col.side) === undefined
            ? { kind: "absent" }
            : val(col.vs) === undefined
              ? { kind: "value", segs: [{ t: c! }], tint: col.role }
              : { kind: "value", segs: [{ t: c! }] },
        ),
      });
    }
  }
}

/** A multi-line string: the key row, then its lines aligned across columns. */
function emitText(
  node: ReviewNode,
  cols: readonly ReviewColumn[],
  open: ReviewOpen,
  depth: number,
  out: ReviewRow[],
  base: Omit<LineRow, "cells">,
  head: (
    render: (col: ReviewColumn, v: unknown) => ReviewSeg[],
    folded: boolean,
  ) => ReviewCell[],
): void {
  const auto = differs(node, cols) || node.attn !== undefined;
  const fid = node.id;
  const isOpen = open(fid, auto);
  if (!isOpen) {
    out.push({
      ...base,
      toggle: { id: fid, open: false },
      cells: head((_, v) => {
        if (typeof v !== "string") return [{ t: fmt(v), faint: true }];
        const ls = v.split("\n");
        const first = ls[0]!;
        return [
          {
            t: fmt(
              first.length > 48
                ? first.slice(0, 46) + "…"
                : first + (ls.length > 1 ? "…" : ""),
            ),
            faint: true,
          },
          { t: `  ${ls.length} lines`, faint: true },
        ];
      }, true),
    });
    return;
  }
  out.push({
    ...base,
    toggle: { id: fid, open: true },
    cells: head(() => [], false),
  });
  // A side the columns are compared with but do not show (the origin, when
  // hidden) is lined up too, so each line still has its pair: drawn columns
  // first, these after, sliced off every row.
  const lined: ReviewColumn[] = [
    ...cols,
    ...[...new Set(cols.map((c) => c.vs))]
      .filter((s) => !cols.some((c) => c.side === s))
      .map((s): ReviewColumn => ({ side: s, vs: s, role: "origin" })),
  ];
  const lines = lined.map((col) => {
    const v = node.vals[col.side];
    return typeof v === "string" ? v.split("\n") : null;
  });
  // Lines align on the merge's; where it has no value (a row it removed),
  // on the origin's, else on whichever side has one.
  const A = Math.max(
    0,
    (["merged", "origin", "mine", "theirs"] as const)
      .map((role) =>
        lined.findIndex((c, ci) => c.role === role && lines[ci] !== null),
      )
      .find((i) => i >= 0) ?? 0,
  );
  const anchor = lines[A] ?? [];
  // Each column's hunks against the anchor column, in anchor coordinates.
  const maps = lines.map((ls) => {
    const before: number[] = [0];
    const after: number[] = [];
    const hunks: [number, number][] = [];
    if (!ls) return { before, after, hunks };
    let i = 0;
    let k = 0;
    let start: number | null = null;
    for (const [op] of lcsOps(anchor, ls)) {
      if (op === "=") {
        if (start !== null) {
          hunks.push([start, i]);
          start = null;
        }
        after[i] = k;
        i++;
        k++;
        before[i] = k;
      } else {
        if (start === null) start = i;
        if (op === "-") {
          after[i] = k;
          i++;
          before[i] = k;
        } else k++;
      }
    }
    if (start !== null) hunks.push([start, i]);
    after[anchor.length] = ls.length;
    return { before, after, hunks };
  });
  if (lines.some((ls) => !ls)) maps[0]!.hunks.push([0, anchor.length]);
  const hunks = maps
    .flatMap((m) => m.hunks)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const regions: [number, number][] = [];
  for (const h of hunks) {
    const last = regions.at(-1);
    if (last && h[0] <= last[1]) last[1] = Math.max(last[1], h[1]);
    else regions.push([h[0], h[1]]);
  }
  const textOf = (ci: number, a: number, z: number) => {
    const ls = lines[ci];
    return ls ? ls.slice(maps[ci]!.before[a], maps[ci]!.after[z]) : null;
  };
  // The origin first: each side's extra lines pair with the origin's.
  const gapOrder = lined
    .map((c, ci) => ({ ci, first: c.role === "origin" ? 0 : 1 }))
    .sort((a, b) => a.first - b.first)
    .map((o) => o.ci);
  const vsIndex = lined.map((col) => lined.findIndex((c) => c.side === col.vs));
  let lineNo = 0;
  const lineBase = () => ({
    kind: "line" as const,
    key: `${fid}\u0003l${lineNo++}`,
    depth: depth + 1,
    text: true,
  });
  const shared = (from: number, to: number) => {
    for (let x = from; x < to; x++)
      out.push({
        ...lineBase(),
        cells: cols.map((_, ci) =>
          lines[ci]
            ? { kind: "value", segs: [{ t: anchor[x]! }] }
            : { kind: "absent" },
        ),
      });
  };
  let at = 0;
  for (const [s, e] of regions) {
    shared(at, s);
    const parts = lined.map((_, ci) => textOf(ci, s, e));
    const anchorPart = parts[A] ?? [];
    // Inside a region, lines pair by likeness (an inserted line never
    // shifts its neighbours out of line), anchored on the anchor column.
    const plan = parts.map((p, ci) =>
      ci === A || !p ? null : pairLines(anchorPart, p),
    );
    // A line only a hidden side has is no row of its own: it only pairs.
    const push = (lineAt: (ci: number) => string | undefined) => {
      if (cols.some((_, ci) => parts[ci] && lineAt(ci) !== undefined))
        out.push(rowOf(lineAt));
    };
    const rowOf = (lineAt: (ci: number) => string | undefined): ReviewRow => {
      const texts = lined.map((_, ci) => lineAt(ci));
      return {
        ...lineBase(),
        cells: cols.map((col, ci): ReviewCell => {
          if (!parts[ci]) return { kind: "absent" };
          const line = texts[ci];
          if (line === undefined) return { kind: "gap" };
          const pairLine = texts[vsIndex[ci]!];
          const segs = wordSegs(line, pairLine, col.role);
          return line !== pairLine
            ? { kind: "value", segs, tint: col.role }
            : { kind: "value", segs };
        }),
      };
    };
    for (let i = 0; i <= anchorPart.length; i++) {
      // The lines the anchor lacks, before its line i, paired across the
      // other columns by likeness too (never by their place in the gap).
      for (const row of alignGap(
        plan.map((pl) => pl?.before[i] ?? []),
        gapOrder,
      ))
        push((ci) => row[ci]);
      if (i < anchorPart.length)
        push((ci) => (ci === A ? anchorPart[i] : plan[ci]?.match[i]));
    }
    at = e;
  }
  shared(at, anchor.length);
}
