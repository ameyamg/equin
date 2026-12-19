import { explanationOf, ongoingOutage } from "./causes";
import type {
  ActiveCause,
  CauseTimeline,
  DotMerge,
  HealthLevel,
  HealthMark,
  HealthMerge,
  HealthStatus,
  RowLevel,
} from "./types";

/**
 * Severity rank, worst first. `unknown` outranks `info` and `ok` so the
 * merged dot can never claim a known state before every row has vouched for
 * itself; `info` outranks `ok` so something worth knowing (a new version
 * waiting, a deploy under way) turns the dot off green (a quiet grey), never
 * hidden in green. `not-applicable` ranks only rows (last); the merge never
 * folds it.
 */
const RANK: Record<RowLevel, number> = {
  critical: 0,
  attention: 1,
  unknown: 2,
  info: 3,
  ok: 4,
  "not-applicable": 5,
  absent: 6,
};

/** `undefined` = a registered status row whose probe has not reported yet. */
export type ReportedStatus = HealthStatus | undefined;

/** The level one reported status stands for: an unreported row is `unknown`. */
export function levelOf(status: ReportedStatus): RowLevel {
  return status === undefined ? "unknown" : status.state;
}

/**
 * True for an attention the user acknowledged (published as `info` with
 * `acknowledged`): its row stays listed, grey, but the dot and the verdict
 * read it as `ok` — the user already knows, so it no longer takes the dot
 * off green.
 */
export function isAcknowledged(status: ReportedStatus): boolean {
  return status?.state === "info" && status.acknowledged !== undefined;
}

/** The level a status folds into the dot and the verdict as. */
function mergedLevelOf(status: ReportedStatus): RowLevel {
  return isAcknowledged(status) ? "ok" : levelOf(status);
}

/**
 * True when the status is "not known yet": unreported, or `unknown` without a
 * summary. An `unknown` WITH a summary is known to be unreadable — a different
 * claim, rendered still rather than pulsing.
 */
export function isPending(status: ReportedStatus): boolean {
  return (
    status === undefined ||
    (status.state === "unknown" && status.summary === undefined)
  );
}

/** True when the status is a known state on its way to another (`transitioning`). */
export function isTransitioning(status: ReportedStatus): boolean {
  return (
    status !== undefined &&
    status.state !== "unknown" &&
    status.state !== "not-applicable" &&
    status.state !== "absent" &&
    status.transitioning === true
  );
}

/** True when the status pulses: not known yet, or on its way to another state. */
export function isPulsing(status: ReportedStatus): boolean {
  return isPending(status) || isTransitioning(status);
}

/**
 * The marks a row shows on the dot INSTEAD of its colour: an ambient
 * attention's `ambient`, or an `info` row's `marks`. Undefined for any other
 * row, which colours the dot as usual.
 */
function ownMarksOf(status: ReportedStatus): readonly HealthMark[] | undefined {
  if (status?.state === "attention") return status.ambient;
  if (status?.state === "info" && status.acknowledged === undefined)
    return status.marks;
  return undefined;
}

/**
 * Fold every status row's status into what the dot shows.
 *
 * Precedence `critical > attention > unknown > info > ok`; `info` never
 * counts (it is not a problem). Zero rows is `ok`: with
 * nothing registered there is nothing that could be wrong, and nothing pending.
 * A `not-applicable` or `absent` row is left out, as if it were not registered.
 */
export function mergeHealth(
  statuses: ReadonlyArray<ReportedStatus>,
  causes: readonly CauseTimeline[],
): HealthMerge {
  const {
    state,
    count,
    transitioning,
    pending,
    causes: active,
  } = fold(statuses, causes, false);
  return { state, count, transitioning, pending, causes: active };
}

/**
 * What the action bar's dot shows: `mergeHealth`, except that an ambient
 * attention row (`HealthStatus.ambient`) or a marked info row (`marks`) folds
 * as `ok` — it neither colours the dot nor counts — and contributes its marks
 * instead. The report's own
 * header's dot is this one too, so the two never disagree; the condition
 * itself is shown as it is in its own row, and the verdict still names it.
 */
export function mergeDot(
  statuses: ReadonlyArray<ReportedStatus>,
  causes: readonly CauseTimeline[],
): DotMerge {
  return fold(statuses, causes, true);
}

/**
 * Both merges, and both apply the cause fold (`explanationOf`): a failure
 * whose `causedBy.at` lies inside an outage of its cause is EXPLAINED — like
 * an acknowledged attention it neither counts nor colours, and it is listed
 * under its cause instead; a failure whose cause's outages are not known yet
 * is not known yet itself. A cause is active (`causes`, and its mark on the
 * dot) while an outage of it is ongoing or it explains a failure.
 */
function fold(
  statuses: ReadonlyArray<ReportedStatus>,
  causes: readonly CauseTimeline[],
  quietAmbient: boolean,
): DotMerge {
  let state: HealthLevel = "ok";
  let count = 0;
  let transitioning = false;
  let pending = false;
  const marks: HealthMark[] = [];
  const explaining = new Map<string, ActiveCause>();
  for (const status of statuses) {
    // Explained first: a failure its cause explains is listed under the cause
    // whatever else it is (ambient included), so the panel, the header and
    // the dot read it the same way.
    const explanation = explanationOf(status, causes);
    if (explanation.kind === "explained") {
      const { cause, outage } = explanation;
      const seen = explaining.get(cause.id);
      explaining.set(cause.id, {
        id: cause.id,
        label: cause.label,
        icon: cause.icon,
        // The latest outage that explains something is the one to name.
        outage:
          seen === undefined || seen.outage.from < outage.from
            ? outage
            : seen.outage,
        explained: (seen?.explained ?? 0) + 1,
      });
      continue;
    }
    // A row that says itself as marks (an ambient attention, a marked info)
    // leaves the dot's colour alone: the mark is what the dot shows of it.
    const own = ownMarksOf(status);
    if (quietAmbient && own !== undefined) {
      marks.push(...own);
      continue;
    }
    if (explanation.kind === "pending") {
      if (RANK.unknown < RANK[state]) state = "unknown";
      pending = true;
      continue;
    }
    const level = mergedLevelOf(status);
    if (level === "not-applicable" || level === "absent") continue;
    if (RANK[level] < RANK[state]) state = level;
    if (level === "attention" || level === "critical") count++;
    if (isPending(status)) pending = true;
    if (isTransitioning(status)) transitioning = true;
  }
  const active: ActiveCause[] = [];
  for (const cause of causes) {
    const ongoing = ongoingOutage(cause);
    const seen = explaining.get(cause.id);
    const outage = ongoing ?? seen?.outage;
    if (outage === undefined) continue;
    active.push({
      id: cause.id,
      label: cause.label,
      icon: cause.icon,
      outage,
      explained: seen?.explained ?? 0,
    });
  }
  for (const cause of active)
    marks.push({
      id: `cause:${cause.id}`,
      icon: cause.icon,
      label: cause.label,
    });
  return { state, count, transitioning, pending, marks, causes: active };
}

/**
 * The report's one-line verdict — the header of the report, and the button's
 * tooltip and accessible name.
 *
 * - `ok` → "All systems normal"; with an active cause, its words instead
 *   ("Offline", or once over "Offline earlier · 2 checks not rechecked yet")
 * - `info`: exactly one informative row → its own words (its state's `title`,
 *   else its summary); more → "N things to know"
 * - some row needs attention: exactly one → that row's own summary (its
 *   state's `title`, when it carries one); more → "N things need attention"
 * - `unknown` while some row is not known yet → "Checking…"
 * - `unknown` where every unknown row said why → its reason, or
 *   "N checks can't be read right now"
 *
 * `not-applicable` and `absent` rows are left out, as in the merge, and a
 * failure its cause explains is never the one named. An active cause is
 * named only when nothing else is (`ok`): a row worth knowing or needing a
 * look speaks first, and the cause's mark on the dot still says it.
 */
export function verdictOf(
  statuses: ReadonlyArray<ReportedStatus>,
  causes: readonly CauseTimeline[],
): string {
  const merged = mergeHealth(statuses, causes);
  switch (merged.state) {
    case "ok": {
      const [first, ...rest] = merged.causes;
      if (first === undefined) return "All systems normal";
      if (rest.length > 0) return merged.causes.map((c) => c.label).join(" · ");
      return causeWords(first);
    }
    case "info": {
      const informative = statuses.filter((s) => mergedLevelOf(s) === "info");
      const only = informative.length === 1 ? informative[0] : undefined;
      const words = only === undefined ? undefined : wordsOf(only);
      return words ?? `${informative.length} things to know`;
    }
    case "unknown": {
      if (merged.pending) return "Checking…";
      const unreadable = statuses.filter((s) => levelOf(s) === "unknown");
      const only = unreadable.length === 1 ? unreadable[0] : undefined;
      if (only?.summary !== undefined) return only.summary;
      return `${unreadable.length} checks can't be read right now`;
    }
    case "attention":
    case "critical": {
      if (merged.count > 1) return `${merged.count} things need attention`;
      const only = statuses.find((s) => {
        const level = levelOf(s);
        return (
          (level === "attention" || level === "critical") &&
          explanationOf(s, causes).kind === "own"
        );
      });
      // `count === 1` guarantees a match; the fallback only satisfies the type.
      const words = only === undefined ? undefined : wordsOf(only);
      return words ?? "1 thing needs attention";
    }
  }
}

/**
 * What an active cause says on its own: its label while its outage lasts
 * ("Offline"); once over, that it still explains failures not rechecked yet.
 */
function causeWords(cause: ActiveCause): string {
  if (cause.outage.to === undefined) return cause.label;
  const checks =
    cause.explained === 1 ? "1 check" : `${cause.explained} checks`;
  return `${cause.label} earlier · ${checks} not rechecked yet`;
}

/** A row's own words for the verdict: a row whose state names itself says its title, else its summary. */
function wordsOf(status: HealthStatus): string | undefined {
  return ("title" in status ? status.title : undefined) ?? status.summary;
}

/**
 * True when a row must be in view whatever the layout says: it needs a look
 * (`attention` / `critical`), is worth knowing (`info`), or is known to be
 * unreadable (`unknown` with a summary) — everything that moves the dot off
 * green. A row that is fine, does not apply, has nothing to say, or is not
 * known yet (the header says "Checking…") may stay tucked away.
 */
export function standsOut(status: ReportedStatus): boolean {
  if (status === undefined) return false;
  switch (status.state) {
    case "attention":
    case "critical":
    case "info":
      return true;
    case "unknown":
      return status.summary !== undefined;
    case "ok":
    case "not-applicable":
    case "absent":
      return false;
  }
}

/**
 * The report's two lists, from its rows in the slot's layout order, each
 * marked `overflow` when the layout puts it in the slot's overflow:
 *
 * - `shown` — every row outside the overflow, in layout order; then every
 *   overflow row that {@link standsOut}, in layout order — so a problem is
 *   never behind the chevron, and it surfaces at the end of the list rather
 *   than pushing the rows the user placed;
 * - `tucked` — the other overflow rows, in layout order: behind the chevron.
 *
 * Deliberately blind to status beyond that: a row keeps its place whatever it
 * reports, so the report does not reshuffle when something turns red.
 */
export function placeRows<R>(
  rows: ReadonlyArray<{ row: R; overflow: boolean }>,
  statusOf: (row: R) => ReportedStatus,
): { shown: R[]; tucked: R[] } {
  const inline: R[] = [];
  const surfaced: R[] = [];
  const tucked: R[] = [];
  for (const { row, overflow } of rows) {
    if (!overflow) inline.push(row);
    else if (standsOut(statusOf(row))) surfaced.push(row);
    else tucked.push(row);
  }
  return { shown: [...inline, ...surfaced], tucked };
}
