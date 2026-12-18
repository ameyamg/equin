import type { RecordedVerdict } from "@plugins/framework/plugins/cli/plugins/test/plugins/main-standing/core";

/**
 * What a file failing at HEAD is suspected of, when it fails at the merge
 * base too: failing cases the base was not seen failing (`casesOnlyHere`).
 */
export interface CaseSuspicion {
  /** Every case the merge base's runs were seen failing. */
  baseFailing: readonly string[];
  /** How many cases the run at HEAD that raised the suspicion ran. */
  cases: number;
}

/**
 * Whether a run of a suspect file at HEAD shows the suspicion again — what
 * the gate's run alone and its reruns at HEAD count as a failure.
 *
 * A file is suspect either whole (`suspicion` undefined: it passed at the
 * merge base, so any failure counts) or for its cases (it failed at the
 * merge base too, on other cases): then a run reproduces only when it fails
 * a case the base was not seen failing — any such case, not only the ones
 * the first run failed, since a break hitting a varying subset of cases is a
 * break all the same. A run failing just cases the base fails too is a run
 * where every suspect case passed: the same evidence as a pass of a
 * whole-file suspect. Before, HEAD's runs counted ANY failing case while the
 * base's reruns counted only the suspect ones: on 2026-12-18
 * live-changes.test.tsx (5 s timeouts hitting a different subset of its
 * windowed cases each run, at the base as at HEAD) was suspect for one case,
 * a rerun at HEAD failed only a case the base fails too, yet counted as
 * failing, and a change that reaches it only through a generated registry
 * was refused (conv-1797585415-tm1k4t).
 *
 * A failing run that ran fewer cases than the one that raised the suspicion
 * (a crash or an aborted suite mid-file), or names no failing case (a load
 * error), shows no suspect case passing: it counts as reproducing.
 */
export function reproducesSuspect(
  run: Pick<RecordedVerdict, "outcome" | "failedCaseIds" | "cases">,
  suspicion: CaseSuspicion | undefined,
): boolean {
  if (run.outcome === "passed") return false;
  if (suspicion === undefined) return true;
  if (run.cases < suspicion.cases || run.failedCaseIds.length === 0)
    return true;
  const baseFailing = new Set(suspicion.baseFailing);
  return run.failedCaseIds.some((c) => !baseFailing.has(c));
}
