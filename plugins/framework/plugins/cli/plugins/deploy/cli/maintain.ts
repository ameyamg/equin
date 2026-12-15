/**
 * `./equin deploy maintain <composition> --server <server>` — run the box's
 * own maintenance now: refresh the package lists, install updates through
 * unattended-upgrades, and run the weekly reboot window (which reboots only
 * when an update asked for it) — the units the box's timers run, started by
 * hand (`apps/deploy/box-os` `boxMaintenanceSh`). Then follow the reboot from
 * here and hold the site's health gate once the box is back, so a run that
 * succeeds says the site serves again.
 *
 * The apt half runs under the box's deploy lock (no deploy beside an
 * upgrade); the reboot takes that lock itself once the script lets it go.
 * Maintenance is the server's, not the site's: the composition names the site
 * whose health gate closes the run (a server serves one site today).
 */
import type { CliAction } from "@plugins/framework/plugins/cli/core";
import { sshRun } from "@plugins/infra/plugins/ssh/server";
import { wallNow } from "@plugins/packages/plugins/deadline/core";
import {
  BOX_MAINTENANCE_REFUSED_EXIT,
  BoxMaintenanceParseError,
  REBOOT_PROGRESS_COMMAND,
  REBOOT_WINDOW_UNIT,
  boxMaintenanceSh,
  judgeRebootProgress,
  parseBoxMaintenanceOutcome,
  type BoxMaintenanceOutcome,
} from "@plugins/apps/plugins/deploy/plugins/box-os/core";
import { REMOTE_SCRIPT_SHEBANG } from "@plugins/apps/plugins/deploy/plugins/deployments/core";
import { REMOTE_SCRIPT_STRICT_SH } from "./internal/remote-preamble";
import { restartScript } from "./internal/restart-script";
import {
  DEPLOY_AGENT_MARGIN_MS,
  RESTART_MS,
  SSH_SHORT_MS,
  breakOnBox,
  refuse,
  remote,
  runScript,
  sshTargetFor,
  withTarget,
  type DeployTarget,
} from "./internal/target";

/** The apt half: a list refresh and a full unattended-upgrades run. */
const MAINTAIN_MS = 45 * 60_000;
/**
 * How long the box may take to reboot and answer SSH again. A bound around a
 * peer we do not control: a box that never comes back is a refusal saying so.
 */
const REBOOT_WAIT_MS = 15 * 60_000;
/**
 * The gap between two looks at a rebooting box. Nothing on a box going down
 * can tell this computer when it is back, so the wait reads it — bounded by
 * {@link REBOOT_WAIT_MS}.
 */
const REBOOT_LOOK_MS = 5_000;

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Follow a started reboot window until the box runs a new boot (`rebooted`)
 * or the window skipped (no reboot asked for any more). A box that does not
 * answer is going down or coming up; one that refuses our key or presents
 * another host key after the reboot is refused by name.
 */
async function followReboot(
  target: DeployTarget,
  before: Extract<BoxMaintenanceOutcome, { kind: "reboot" }>,
): Promise<"rebooted" | "skipped"> {
  // External: the box reboots on its own clock, whether or not this machine
  // sleeps meanwhile.
  const deadline = wallNow("external") + REBOOT_WAIT_MS;
  let last = "";
  let wentDown = false;
  /** The last answer that was neither "down" nor a reading: said if the wait runs out. */
  let lastError = "";
  while (wallNow("external") < deadline) {
    const result = await sshRun(sshTargetFor(target, SSH_SHORT_MS), [
      REBOOT_PROGRESS_COMMAND,
    ]);
    if (!result.ok) {
      switch (result.kind) {
        case "unreachable":
        case "timeout":
          // Going down, or not up yet.
          if (!wentDown) console.log("[~] the box is down, rebooting");
          wentDown = true;
          break;
        case "unknown":
        case "command-failed":
          // A connection cut mid-command while the box goes down reads like
          // this too; kept, and named if the wait runs out.
          lastError = `${result.kind}: ${result.message}`;
          break;
        case "dns":
        case "auth":
        case "host-key-mismatch":
          return refuse(
            `after its reboot, ${target.server.name} refused this computer's SSH (${result.kind}): ${result.message}`,
            null,
            result.dial,
          );
      }
    } else {
      let progress;
      try {
        progress = judgeRebootProgress(result.stdout, before);
      } catch (err) {
        if (err instanceof BoxMaintenanceParseError)
          breakOnBox(err.message, {
            step: "maintain-reboot-progress",
            output: result.stdout,
          });
        throw err;
      }
      switch (progress.kind) {
        case "rebooted":
          console.log(`[ok] ${target.server.name} rebooted and answers again`);
          return "rebooted";
        case "skipped":
          console.log(
            "[ok] the reboot window skipped: no update asks for a reboot any more",
          );
          return "skipped";
        case "failed":
          return breakOnBox(progress.detail, {
            step: "maintain-reboot-window",
            output: result.stdout,
          });
        case "waiting":
          if (progress.state !== last) {
            console.log(
              `[~] ${REBOOT_WINDOW_UNIT}.service is ${progress.state}: waiting for it to reboot the box`,
            );
            last = progress.state;
          }
      }
    }
    await sleep(REBOOT_LOOK_MS);
  }
  return refuse(
    `${target.server.name} did not ${wentDown ? "come back" : "reboot"} within ${REBOOT_WAIT_MS / 60_000} minutes of its reboot window starting` +
      (wentDown
        ? ": it may still be booting — check it in the server's console."
        : ` (${REBOOT_WINDOW_UNIT}.service ${last || "never answered"}): journalctl -u ${REBOOT_WINDOW_UNIT} on the box says why.`) +
      (lastError === "" ? "" : ` Last SSH error: ${lastError}`),
  );
}

const run: CliAction<[string], { server: string }> = async (
  composition,
  opts,
) => {
  return withTarget(
    {
      composition,
      serverRef: opts.server,
      verb: "maintain",
      ttlMs:
        MAINTAIN_MS +
        REBOOT_WAIT_MS +
        RESTART_MS +
        4 * SSH_SHORT_MS +
        DEPLOY_AGENT_MARGIN_MS,
    },
    async (target) => {
      const { server, install, deployment } = target;

      // The reboot is the window's own unit: a box converged before the
      // window existed has none, and maintenance must not invent one.
      const load = (
        await remote(
          target,
          [`systemctl show ${REBOOT_WINDOW_UNIT}.service -p LoadState --value`],
          {
            timeoutMs: SSH_SHORT_MS,
            what: "reading the reboot window",
            step: "maintain-window-check",
          },
        )
      ).trim();
      if (load !== "loaded") {
        refuse(
          `${server.name} has no reboot window (${REBOOT_WINDOW_UNIT}.service is ${load || "unknown"}): deploy the site once — its converge installs the window — then run maintenance again.`,
        );
      }

      console.log(
        `Maintaining ${server.name} (${server.host}): package lists, updates, then the reboot window`,
      );
      const stdout = await runScript(target, {
        script: `${REMOTE_SCRIPT_SHEBANG}
# GENERATED by \`./equin deploy maintain\` — do NOT edit on the host.
${REMOTE_SCRIPT_STRICT_SH}
${boxMaintenanceSh()}`,
        remoteName: "equin-maintain.sh",
        timeoutMs: MAINTAIN_MS,
        what: "maintenance",
        refusalExit: BOX_MAINTENANCE_REFUSED_EXIT,
        // systemd owns the apt units: a lost session does not stop them.
        note: "If the SSH session was lost, the upgrade may still be running on the box (holding its deploy lock) and its reboot window may still reboot it: press Check now on the server's OS row before maintaining again.",
      });
      let outcome: BoxMaintenanceOutcome;
      try {
        outcome = parseBoxMaintenanceOutcome(stdout);
      } catch (err) {
        if (err instanceof BoxMaintenanceParseError)
          breakOnBox(err.message, {
            step: "maintenance-outcome",
            output: stdout,
          });
        throw err;
      }

      const rebooted =
        outcome.kind === "reboot"
          ? (await followReboot(target, outcome)) === "rebooted"
          : false;

      console.log(`[~] checking "${composition}" serves again`);
      await runScript(target, {
        script: restartScript({
          install,
          loopbackPort: deployment.loopbackPort,
          mode: "gate-only",
        }),
        remoteName: `equin-gate-${composition}.sh`,
        timeoutMs: RESTART_MS,
        what: "health check",
      });
      console.log(
        `\n[done] ${server.name} is maintained${rebooted ? " and rebooted" : ", no reboot needed"}; "${composition}" serves again.`,
      );
    },
  );
};

export default run;
