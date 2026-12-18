import {
  ownFailure,
  type HealthStatus,
} from "@plugins/shell/plugins/health-report/web";
import {
  BOX_OS_THRESHOLDS,
  boxOsProblems,
  spanWords,
  worstLevel,
  type BoxOsRow,
} from "../../core";

/**
 * A server's OS row in the health report, from its last probe. Pure: `now`
 * is this computer's clock. Never `ok` for what is not known: an unreadable
 * box is `unknown`, saying why; a server never probed HERE is
 * `not-applicable` (only main runs the check — a worktree or a demo never
 * does, and must not grey its dot for it); a probe older than
 * `readStaleMs` keeps its verdict and says how old it is (a worktree's
 * fork of main's row is a real reading, dated). A read is judged against
 * the scope stored with it: a server that hosts no site is not judged by
 * what only a deploy installs.
 */
export function boxOsStatus(
  row: BoxOsRow | undefined,
  now: number,
): HealthStatus {
  if (row === undefined)
    return {
      state: "not-applicable",
      summary: "Not checked yet: main checks every six hours",
    };
  const { read } = row;
  if (read.kind === "unreadable") {
    // A demo's stand-in has no box: nothing to say about its OS.
    if (read.reason === "stand-in") return { state: "absent" };
    return { state: "unknown", summary: read.message };
  }
  const age = now - row.checkedAt.getTime();
  const asOf =
    age > BOX_OS_THRESHOLDS.readStaleMs ? `as of ${spanWords(age)} ago` : null;
  const problems = boxOsProblems(
    read.facts,
    {
      securitySeen: row.securitySeen,
      caddySince: row.caddySince?.getTime() ?? null,
    },
    now,
    read.scope,
  );
  const other =
    read.facts.updates.kind === "read" && read.facts.updates.otherCount > 0
      ? `${read.facts.updates.otherCount} other update${read.facts.updates.otherCount === 1 ? "" : "s"} waiting`
      : null;
  const level = worstLevel(problems);
  if (problems.length === 0) {
    return {
      state: "ok",
      summary: [`${read.facts.os.prettyName} up to date`, other, asOf]
        .filter((p) => p !== null)
        .join(" · "),
    };
  }
  // An `ok` problem is in its grace: said, the row still green.
  const summary = [...problems.map((p) => p.text), other, asOf]
    .filter((p) => p !== null)
    .join(" · ");
  // The box's own state, read over SSH that answered (a probe that could not
  // reach the box is `unreadable` above): nothing outside the box explains it.
  return level === "ok" || level === "info"
    ? { state: level, summary }
    : { state: level, summary, causedBy: ownFailure };
}
