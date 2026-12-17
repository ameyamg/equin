import {
  foldCase,
  type Filter,
} from "@plugins/network/plugins/live/plugins/filter/core";
import { labelOfBundle } from "../../core";

/**
 * What a residual's root conjuncts say about the threads that can pass it,
 * as far as sorting's own table can answer: `needs` (a `needsYou = true`
 * conjunct), `bundles` (a `bundle` conjunct over built-in bundles),
 * `parcels` / `trips` (a `parcel` / `trip` conjunct naming its values: the
 * threads sorting's parcel and trip indexes map to them), or `null`
 * (nothing sorting stores decides it — a bundled label's value, read from
 * the thread's labels, or any other residual).
 *
 * Each spelling the filter language gives "is this bundle" counts: `eq`,
 * `in`, and `eqCi` — the text filter's "is", which a bundle view's locked
 * rule lowers to. The built-in ids are lower-case ASCII, so `eqCi` names
 * the same bundle as `eq` of its folded operand.
 */
export function candidateClause(
  residual: Filter,
):
  | { kind: "needs" }
  | { kind: "bundles"; values: string[] }
  | { kind: "states"; values: UnsortedState[] }
  | { kind: "parcels"; values: string[] }
  | { kind: "trips"; values: string[] }
  | null {
  const conjuncts: readonly Filter[] =
    "and" in residual ? residual.and : [residual];
  for (const c of conjuncts) {
    const states = unsortedStates(c);
    if (states !== null) return { kind: "states", values: states };
    if (!("column" in c)) continue;
    const clause = c as { column: string; op: string; operand?: unknown };
    if (
      clause.column === "needsYou" &&
      clause.op === "eq" &&
      clause.operand === true
    ) {
      return { kind: "needs" };
    }
    if (clause.column === "parcel" || clause.column === "trip") {
      const values =
        clause.op === "eq"
          ? [clause.operand]
          : clause.op === "in"
            ? (clause.operand as unknown[])
            : null;
      if (values === null || values.some((v) => typeof v !== "string"))
        continue;
      return {
        kind: clause.column === "parcel" ? "parcels" : "trips",
        values: values as string[],
      };
    }
    if (clause.column !== "bundle") continue;
    const values =
      clause.op === "eq"
        ? [clause.operand]
        : clause.op === "eqCi" && typeof clause.operand === "string"
          ? [foldCase(clause.operand)]
          : clause.op === "in"
            ? (clause.operand as unknown[])
            : null;
    if (
      values === null ||
      values.some((v) => typeof v !== "string" || labelOfBundle(v) !== null)
    )
      continue;
    return { kind: "bundles", values: values as string[] };
  }
  return null;
}

/** A thread's `sortState` that is not `sorted`: Pending's (the sidebar view of what is still to sort). */
export type UnsortedState = "sorting" | "failed";

const UNSORTED: readonly string[] = ["sorting", "failed"];

/**
 * The thread states a `sortState` conjunct asks for, when each is one a
 * sort row can name (`sorting`, `failed`): `eq` / `eqCi` (the text filter's
 * "is") / `in`, or an `or` of those (Pending's "is sorting or is failed").
 * `sorted` — nearly every thread — or any other spelling: `null`.
 */
function unsortedStates(c: Filter): UnsortedState[] | null {
  if ("or" in c) {
    const parts = c.or.map(unsortedStates);
    if (parts.length === 0 || parts.some((p) => p === null)) return null;
    return [...new Set(parts.flatMap((p) => p!))];
  }
  if (!("column" in c)) return null;
  const clause = c as { column: string; op: string; operand?: unknown };
  if (clause.column !== "sortState") return null;
  const values =
    clause.op === "eq"
      ? [clause.operand]
      : clause.op === "eqCi" && typeof clause.operand === "string"
        ? [foldCase(clause.operand)]
        : clause.op === "in" && Array.isArray(clause.operand)
          ? clause.operand
          : null;
  if (
    values === null ||
    values.length === 0 ||
    values.some((v) => typeof v !== "string" || !UNSORTED.includes(v))
  )
    return null;
  return values as UnsortedState[];
}
