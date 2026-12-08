/**
 * `./equin deploy ship <composition> --server <server> [--release <run-id>]`
 * — put a bundle on a converged host and activate it behind a health gate.
 *
 * Bundle discovery is `@plugins/release/plugins/bundles`, which returns a
 * verdict rather than exiting so a UI can ask the same question; ship's own job
 * is to turn that refusal into an exit, and to refuse an un-converged host
 * BEFORE a 100MB upload rather than at `systemctl restart` after it.
 */
import type { CliAction } from "@plugins/framework/plugins/cli/core";
import {
  INSTALL_ROOT,
  UNIT_TEMPLATE_PATH,
  listenAddress,
  releaseDir,
} from "@plugins/apps/plugins/deploy/plugins/deployments/core";
import { sshRun, sshUpload } from "@plugins/infra/plugins/ssh/server";
import { bundleRefusalMessage } from "@plugins/release/plugins/bundles/core";
import { resolveBundle } from "@plugins/release/plugins/bundles/server";
import { activateScript } from "./internal/activate-script";
import {
  purgeAfterRun,
  refuseOnPurgeFailures,
  resolveEdgeCache,
} from "./internal/edge-purge";
import {
  ACTIVATE_MS,
  SSH_SHORT_MS,
  UPLOAD_MS,
  refuse,
  remote,
  withTarget,
  DEPLOY_AGENT_MARGIN_MS,
  runScript,
  sshFailed,
  sshTargetFor,
  deployNamespace,
} from "./internal/target";

const run: CliAction<[string], { server: string; release?: string }> = async (
  composition,
  opts,
) => {
  // The deploy key is held by central's ssh-agent for this whole invocation
  // (sized from the verb's SSH budgets) and ended when it returns or exits.
  return withTarget(
    {
      composition,
      serverRef: opts.server,
      verb: "ship",
      ttlMs:
        UPLOAD_MS + ACTIVATE_MS + 3 * SSH_SHORT_MS + DEPLOY_AGENT_MARGIN_MS,
    },
    async (target) => {
      const { install, deployment, server } = target;

      // The platform is taken from the server's health row, never a flag —
      // and `resolveBundle` asserts RELEASE.json agrees with it. It returns a
      // verdict rather than exiting, so the same call answers for a UI; the
      // exit is this command's own translation of a refusal.
      const resolution = await resolveBundle({
        // This checkout's own namespace — the same one a `release` run from here
        // writes under, so the two halves of a hand-run release/ship pair agree.
        namespace: await deployNamespace(),
        composition,
        platform: target.platform,
        release: opts.release,
      });
      if (!resolution.ok) refuse(bundleRefusalMessage(resolution.refusal));
      const bundle = resolution;
      const dir = releaseDir(composition, bundle.runId);

      console.log(
        `Shipping "${composition}" ${bundle.runId} to ${server.name} (${server.host})`,
      );
      console.log(`  Bundle:  ${bundle.localPath} (${target.platform})`);
      console.log(`  Target:  ${dir}/${bundle.binaryName}`);

      // Pre-flight: is this host actually converged for this composition?
      // Without it, an un-converged host fails at `systemctl restart` — after
      // a 100MB upload and a flip — so the honest refusal is here, before
      // either. `command-failed` means the remote `test` RAN and said no;
      // anything else is an SSH-layer problem and must not be read as "not
      // converged".
      // The install root, install and releases dirs must be root's (and real
      // dirs, not links) BEFORE the upload: `mkdir -p` and the upload write
      // there as root, and a dir the run user could write would let it plant
      // a symlink that upload follows. A box converged before that rule has
      // them owned by the run user; its next converge takes them over.
      const converged = await sshRun(sshTargetFor(target, SSH_SHORT_MS), [
        "test",
        "-f",
        UNIT_TEMPLATE_PATH,
        "-a",
        "-f",
        install.envFile,
        ...[INSTALL_ROOT, install.installDir, install.releasesDir].flatMap(
          (d) => ["-a", "!", "-h", d, "-a", "-O", d],
        ),
      ]);
      if (!converged.ok) {
        if (converged.kind === "command-failed") {
          refuse(
            `server "${server.name}" is not converged for "${composition}" ` +
              `(${UNIT_TEMPLATE_PATH} or ${install.envFile} is missing, or ` +
              `${INSTALL_ROOT}, ${install.installDir} or ${install.releasesDir} is not root's). Run:\n` +
              `  ./equin deploy converge ${composition} --server ${opts.server}`,
          );
        }
        refuse(
          `checking whether ${server.name} is converged failed (${converged.kind}): ` +
            `${converged.message}\n${converged.stderr}`,
        );
      }

      // Resolved before the upload: a cloudflare edge keeps the HTML, so a ship
      // that could not purge it afterwards must not start (its zone's Cache Rule
      // is kept on the way).
      const edgePurge = await resolveEdgeCache(target);

      // `scp` does not create the remote parent dir, and making the upload
      // primitive silently do two things would hide that from every caller.
      await remote(target, ["mkdir", "-p", dir], {
        timeoutMs: SSH_SHORT_MS,
        what: `creating ${dir}`,
        step: "create-release-dir",
      });

      console.log("  • uploading bundle");
      const upload = await sshUpload(
        sshTargetFor(target, UPLOAD_MS),
        bundle.localPath,
        `${dir}/${bundle.binaryName}`,
      );
      if (!upload.ok) {
        sshFailed(target, upload, {
          step: "upload-bundle",
          what: "uploading the bundle",
        });
      }

      console.log("  • activating (flip + restart + health gate)");
      // A purge failure is collected and reported once the activation's own
      // verdict is out: a failed gate exits with its log, a passed one refuses
      // below. The purge itself runs on both paths — a passed gate serves new
      // pages, a failed one served them and swapped back.
      const purgeFailures: string[] = [];
      await runScript(target, {
        script: activateScript({
          install,
          runId: bundle.runId,
          binaryName: bundle.binaryName,
          loopbackPort: deployment.loopbackPort,
        }),
        remoteName: `equin-activate-${composition}.sh`,
        timeoutMs: ACTIVATE_MS,
        what: "activate",
        afterRun:
          edgePurge === null
            ? undefined
            : purgeAfterRun(edgePurge, purgeFailures),
      });
      refuseOnPurgeFailures(purgeFailures);

      console.log(
        `\n[done] ${server.name} is serving "${composition}" ${bundle.runId}.`,
      );
      if (deployment.hostnames.length > 0) {
        for (const hostname of deployment.hostnames) {
          console.log(`  https://${hostname}`);
        }
      } else {
        console.log(
          `  No hostname on this deployment — reachable only at ${listenAddress(
            deployment.loopbackPort,
          )} on the host.`,
        );
      }
    },
  );
};

export default run;
