import type { JsonValue } from "../types";
import {
  combineBoth,
  pairRows,
  rowKey,
  type PickedDecision,
} from "./deep-merge";
import type { ConfigMergeRecord } from "./merge-record";
import { recordMerges } from "./merge-record";
import { sameFieldValue, withoutSeededIds } from "./merge-review";
import { alignMergePath, valueAtMergePath } from "./placement";

// A chain of automatic merges: every merge of one document since a person
// last validated it, kept in ONE record so the review and Undo always compare
// against what the person validated, however many updates merged since.
//
// What validates a document (ends its chain — the next merge starts afresh):
// - Looks good / Dismiss (the record's `acknowledgedAt`);
// - Undo (`undoneAt`) — the person chose the conflict;
// - resolving a conflict by hand (Keep my values, Accept new defaults, Merge,
//   Reset all): each writes the override under the newest origin's hash, so it
//   no longer anchors on the record's `toHash`; Accept / Reset remove the
//   record outright.
// What does not:
// - an edit of a field: the person changed one value, they did not look at
//   what the merges decided. It is kept as the link's `editedFields`, and makes
//   Undo refused (it would discard the edit) until the person validates;
// - a per-field review choice (Keep / Use mine / Use update's): one value,
//   carried in `resolutions`;
// - the placement job and the update notification.

type RecordDecision = ConfigMergeRecord["decisions"][number];

const pathId = (path: readonly string[]): string => path.join("\u0001");

/**
 * Whether a merge about to run over the document continues `previous`'s
 * chain: nobody validated it (not acknowledged, not undone) and the stale
 * override is still anchored on the origin it merged onto (`toHash`) — a
 * conflict resolved by hand re-anchors it on a newer one.
 */
export function continuesMergeChain(
  previous: ConfigMergeRecord,
  overrideHash: string,
): boolean {
  return (
    previous.acknowledgedAt === undefined &&
    previous.undoneAt === undefined &&
    overrideHash === previous.toHash
  );
}

/** Whether `path` is `prefix` or lies under it. */
function under(path: readonly string[], prefix: readonly string[]): boolean {
  return (
    path.length >= prefix.length && prefix.every((seg, i) => path[i] === seg)
  );
}

/**
 * The decisions of a chain, one per path, against the validated state:
 *
 * - an earlier decision keeps its base and yours (what the person validated);
 *   a `picked` takes the newest theirs (`latestTheirs` at its path) and its
 *   both value is recomputed against it, and it is dropped once the newest
 *   default is the person's own value — nothing is left that both sides
 *   changed; a pick the latest merge made again takes its cause and side in
 *   use (what the document holds now). An `order` pick's three orders are
 *   read again from the chain's states, rows paired across all three;
 * - a path only the latest merge decided reads its base and yours from the
 *   validated state too;
 * - a removal (the latest update dropped or renamed a value of yours) replaces
 *   every earlier decision at or under its path — dropped with it, or moved
 *   under the new name — and carries your validated value.
 */
export function chainDecisions(
  previous: Pick<ConfigMergeRecord, "decisions" | "inputs">,
  latest: readonly RecordDecision[],
  latestTheirs: JsonValue,
): RecordDecision[] {
  const base = previous.inputs.base as JsonValue;
  const yours = {
    ...previous.inputs.base,
    ...previous.inputs.yours,
  } as JsonValue;
  // One spelling per row across the chain: each merge pairs a row by the key
  // its own three sides carry, the chain by the key all its states carry.
  const states = [base, yours, latestTheirs];
  const align = (d: RecordDecision): RecordDecision =>
    ({
      ...d,
      path: alignMergePath(d.path, states),
      ...(d.kind === "removed-renamed"
        ? { to: alignMergePath(d.to, states) }
        : {}),
    }) as RecordDecision;
  const out = new Map<string, RecordDecision>();
  for (const d of previous.decisions.map(align)) out.set(pathId(d.path), d);
  for (const d of latest.map(align)) {
    const id = pathId(d.path);
    const earlier = out.get(id);
    if (d.kind === "picked") {
      // The latest merge's pick is what the document holds now (its cause and
      // side in use); the person's validated base and yours stay the earlier
      // one's when it spoke of the same kind of value.
      const sameShape =
        earlier?.kind === "picked" &&
        (earlier.cause === "order") === (d.cause === "order");
      out.set(id, {
        ...d,
        path: [...d.path],
        base: sameShape ? earlier.base : sideAt(d.cause, base, d.path),
        yours: sameShape ? earlier.yours : sideAt(d.cause, yours, d.path),
        theirs: d.theirs,
      });
      continue;
    }
    const validatedYours =
      earlier !== undefined && "yours" in earlier
        ? earlier.yours
        : valueAtMergePath(yours, d.path);
    // A removal: the value is gone whatever an earlier merge kept there.
    for (const [key, e] of [...out]) {
      if (!under(e.path, d.path)) continue;
      out.delete(key);
      if (d.kind === "removed-renamed" && e.path.length > d.path.length) {
        const moved = [...d.to, ...e.path.slice(d.path.length)];
        out.set(pathId(moved), { ...e, path: moved } as RecordDecision);
      }
    }
    out.set(id, {
      ...d,
      path: [...d.path],
      ...(d.kind === "removed-renamed" ? { to: [...d.to] } : {}),
      yours: validatedYours ?? d.yours,
    } as RecordDecision);
  }
  const chained: RecordDecision[] = [];
  for (const d of out.values()) {
    if (d.kind !== "picked") {
      chained.push(d);
      continue;
    }
    const { both: _stale, ...rest } = d;
    const sides =
      d.cause === "order"
        ? orderSides([base, yours, latestTheirs], d.path)
        : {
            base: d.base as JsonValue | undefined,
            yours: d.yours as JsonValue | undefined,
            theirs: valueAtMergePath(latestTheirs, d.path),
          };
    if (sameFieldValue(sides.theirs, sides.yours)) continue;
    const both = combineBoth(d.cause, sides.base, sides.yours, sides.theirs);
    chained.push({
      ...rest,
      ...sides,
      ...(both === undefined ? {} : { both }),
    });
  }
  return chained;
}

/**
 * One state's side of a pick at `path`: the value there (an `order` pick's
 * is read again by `orderSides` once the chain is known).
 */
function sideAt(
  cause: PickedDecision["cause"],
  doc: JsonValue,
  path: readonly string[],
): JsonValue | undefined {
  return cause === "order" ? undefined : valueAtMergePath(doc, path);
}

/**
 * The row orders of the list at `path` in the chain's base, yours and newest
 * theirs — each row named by the key all three carry (`pairRows`), as the
 * merge names them; a list that cannot be paired names rows by their own key.
 */
function orderSides(
  docs: readonly [JsonValue, JsonValue, JsonValue],
  path: readonly string[],
): { base?: JsonValue; yours?: JsonValue; theirs?: JsonValue } {
  const lists = docs.map((doc) => {
    const value = valueAtMergePath(doc, path);
    return Array.isArray(value) ? (withoutSeededIds(value) as JsonValue[]) : [];
  });
  const paired = pairRows(lists);
  const keys = (i: number): JsonValue =>
    paired
      ? [...paired[i]!.keys()]
      : lists[i]!.flatMap((row) => {
          const key = rowKey(row);
          return key === null ? [] : [key];
        });
  return { base: keys(0), yours: keys(1), theirs: keys(2) };
}

/**
 * `latest` (a merge's record as `buildMergeRecord` made it) chained onto
 * `previous` (`continuesMergeChain`): the validated state, Undo's target and
 * the review resolutions stay `previous`'s; the newest origin, the result,
 * the id, the placement and the stamps are `latest`'s; the decisions are the
 * whole chain's (`chainDecisions`) and `merges` gains `latest`'s link, with
 * `editedFields` — the top-level fields the document was changed in since
 * `previous` wrote it.
 */
export function chainMergeRecord(
  previous: ConfigMergeRecord,
  latest: ConfigMergeRecord,
  editedFields: readonly string[],
): ConfigMergeRecord {
  const links = recordMerges(latest);
  const own = links[links.length - 1];
  if (own === undefined || links.length !== 1)
    throw new Error(
      `[config-v2] chainMergeRecord: merge ${latest.id} is a chain already (${links.length} merges); only a fresh merge chains.`,
    );
  return {
    ...latest,
    fromHash: previous.fromHash,
    inputs: {
      base: previous.inputs.base,
      yours: previous.inputs.yours,
      theirs: latest.inputs.theirs,
    },
    undo: previous.undo,
    decisions: chainDecisions(
      previous,
      latest.decisions,
      latest.inputs.theirs as JsonValue,
    ),
    resolutions: [...previous.resolutions, ...latest.resolutions],
    merges: [
      ...recordMerges(previous),
      { ...own, editedFields: [...editedFields] },
    ],
  };
}
