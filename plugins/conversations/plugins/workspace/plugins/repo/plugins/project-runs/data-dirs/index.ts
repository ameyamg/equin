import { defineDataDir } from "@plugins/infra/plugins/paths/core";

/**
 * One directory per project run (`<runId>/`): `spec.json` (what the backend
 * resolved for `./equin project-exec`), `log` (the command's output),
 * `result.json` (what it wrote to `$EQUIN_RESULT`, when it did) and
 * `outcome.json` (the runner's record of how it ended). Nothing is written in
 * the project's own checkout.
 */
export const projectRunsDir = defineDataDir({
  kind: "state",
  name: "project-runs",
  owner: "conversations/workspace/repo/project-runs",
  description:
    "Registered projects' command runs (a land's check, an agent's run): each run's spec, log, structured result and outcome",
  reclaim: { kind: "ttl", ttlDays: 30 },
});

export default [projectRunsDir];
