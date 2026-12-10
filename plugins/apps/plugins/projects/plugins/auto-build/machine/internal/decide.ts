/**
 * What the auto-build does for one project, decided from durable state only —
 * the manifest, the checkout's HEAD and the project's latest build on main —
 * so every edge (main moving, the config changing, a build ending, a boot)
 * asks the same question and an extra edge is free.
 *
 * - `build` — main's head has no build yet: build `command` at `sha`.
 * - `await` — a build is in flight: decide again once it ends (main may have
 *   moved past the commit it builds).
 * - `idle` — nothing to do, and why (no app build declared, already built,
 *   the checkout not on main).
 *
 * A build that FAILED at the head is a verdict, not retried (as equin's own
 * `wantsBuild`): the next advance of main, or a person's Build, is the next
 * attempt. So is a canceled one — a person stopped it.
 */
export type AutoBuildDecision<Id extends string = string> =
  | { kind: "build"; command: string; sha: string }
  | { kind: "await"; runId: Id }
  | { kind: "idle"; reason: string };

export interface AutoBuildInput<Id extends string = string> {
  /** The command the manifest's `app.build` names; null when it names none. */
  buildCommand: string | null;
  /** The project's own checkout: its branch and HEAD. */
  checkout: { branch: string; sha: string };
  /** The project's latest build on main (`latestMainBuild`), if any. */
  latest: { id: Id; headSha: string; finished: boolean } | null;
}

/** The branch a project lands on and its app is built from. */
const MAIN = "main";

export function decideAutoBuild<Id extends string>(
  input: AutoBuildInput<Id>,
): AutoBuildDecision<Id> {
  if (input.buildCommand === null)
    return {
      kind: "idle",
      reason: "the manifest's app names no build command",
    };
  if (input.latest !== null && !input.latest.finished)
    return { kind: "await", runId: input.latest.id };
  // A build runs in the project's own checkout, which a land fast-forwards
  // on main: on any other branch it would build a tree main never had.
  if (input.checkout.branch !== MAIN)
    return {
      kind: "idle",
      reason: `the project's checkout is on ${input.checkout.branch}, not ${MAIN}`,
    };
  if (input.latest !== null && input.latest.headSha === input.checkout.sha)
    return { kind: "idle", reason: `already built at ${input.checkout.sha}` };
  return {
    kind: "build",
    command: input.buildCommand,
    sha: input.checkout.sha,
  };
}
