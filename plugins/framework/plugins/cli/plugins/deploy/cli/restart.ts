/**
 * `./equin deploy restart <composition> --server <server>` — restart the
 * installed service and hold the ship's health gate.
 *
 * For a site whose server answers but whose equin is not running (the box
 * link's `down`). It converges nothing and ships nothing: the unit restarts on
 * the release `current` already names, and the gate proves that release is the
 * one answering, settled. Nothing to revert — a release that will not come back
 * is reported with its journal.
 */
import type { CliAction } from "@plugins/framework/plugins/cli/core";
import { restartScript } from "./internal/restart-script";
import {
  DEPLOY_AGENT_MARGIN_MS,
  RESTART_MS,
  SSH_SHORT_MS,
  runScript,
  withTarget,
} from "./internal/target";

const run: CliAction<[string], { server: string }> = async (
  composition,
  opts,
) => {
  // The deploy key is held by central's ssh-agent for this whole invocation
  // (sized from the verb's SSH budgets) and ended when it returns or exits.
  return withTarget(
    {
      composition,
      serverRef: opts.server,
      verb: "restart",
      ttlMs: RESTART_MS + SSH_SHORT_MS + DEPLOY_AGENT_MARGIN_MS,
    },
    async (target) => {
      const { server, install, deployment } = target;

      console.log(
        `Restarting "${composition}" on ${server.name} (${server.host}): ${install.unit}`,
      );
      await runScript(target, {
        script: restartScript({
          install,
          loopbackPort: deployment.loopbackPort,
        }),
        remoteName: `equin-restart-${composition}.sh`,
        timeoutMs: RESTART_MS,
        what: "restart",
      });
      console.log(`\n[done] ${server.name} is serving "${composition}" again.`);
    },
  );
};

export default run;
