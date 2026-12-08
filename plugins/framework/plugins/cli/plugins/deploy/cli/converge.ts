/**
 * `./equin deploy converge <composition> --server <server>` — make a host
 * serve a composition: run user, dir layout, the `env` EnvironmentFile, Caddy,
 * the systemd unit, the firewall.
 *
 * Every refusal comes BEFORE the first host mutation, and each is named: a
 * non-Debian host, a hostname a Caddyfile cannot hold, a composition carrying
 * owner data behind a public hostname, a closure needing `infra/secrets`, or a
 * deploy secret the closure declares that the user has not approved for this
 * deployment. Past those, the whole host state is one generated, idempotent
 * script, and the approved secrets reach it over the SSH session's stdin.
 */
import type { CliAction } from "@plugins/framework/plugins/cli/core";
import {
  listDeployments,
  listenAddress,
} from "@plugins/apps/plugins/deploy/plugins/deployments/core";
import { callEndpoint } from "@plugins/infra/plugins/endpoints/server";
import { isLinuxTag } from "@plugins/release/core";
import {
  assertCaddySafeHostname,
  assertClosureSafe,
} from "./internal/closure-guards";
import { convergeScript } from "./internal/converge-script";
import { approvedSecretEnv, secretEnvStdin } from "./internal/secret-env";
import {
  ensureTierPublicKey,
  tierKeyComment,
} from "@plugins/apps/plugins/deploy/plugins/box-access/server";
import {
  listApprovers,
  listDeliverableApproverChanges,
} from "@plugins/auth/plugins/privileged-access/server";
import {
  ensureLinkKey,
  linkSshTarget,
  readLinkKey,
} from "@plugins/apps/plugins/deploy/plugins/box-link/plugins/link-key/server";
import {
  verifyLinkAccess,
  type LinkAccessVerdict,
} from "@plugins/apps/plugins/deploy/plugins/box-link/plugins/link-key/machine";
import {
  LINK_ACCOUNT,
  linkPorts,
} from "@plugins/apps/plugins/deploy/plugins/box-link/plugins/link-key/core";
import {
  purgeAfterRun,
  refuseOnPurgeFailures,
  resolveEdgeCache,
} from "./internal/edge-purge";
import {
  CONVERGE_MS,
  SSH_SHORT_MS,
  refuse,
  withTarget,
  DEPLOY_AGENT_MARGIN_MS,
  runScript,
  toBackend,
  withDb,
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
      verb: "converge",
      ttlMs: CONVERGE_MS + SSH_SHORT_MS + DEPLOY_AGENT_MARGIN_MS,
    },
    async (target) => {
      const { install, deployment, server } = target;

      console.log(
        `Converging "${composition}" on ${server.name} (${server.host})`,
      );
      console.log(`  Install: ${install.installDir} as ${install.runUser}`);
      console.log(`  Listen:  ${listenAddress(deployment.loopbackPort)}`);
      console.log(
        `  Hosts:   ${
          deployment.hostnames.length > 0
            ? deployment.hostnames.join(", ")
            : "(none — loopback only)"
        }`,
      );
      console.log(`  Edge:    ${deployment.edge}`);

      // ── Refusals, all of them before the first host mutation ──────────────────
      // apt-get / systemd / ufw make this script Debian-family-specific, so a
      // non-Linux server is a refusal rather than a confusing mid-script error.
      if (!isLinuxTag(target.platform)) {
        refuse(
          `server "${server.name}" reports ${target.platform}; converge targets Debian/Ubuntu ` +
            `Linux (it uses apt-get, systemd and ufw).`,
        );
      }
      for (const hostname of deployment.hostnames)
        assertCaddySafeHostname(hostname);
      await assertClosureSafe(target);
      // The edge decides box-wide state — Caddy's global trust list and the
      // firewall — so every site on one server must agree on it. A `cloudflare`
      // converge beside a `direct` site would firewall that site's visitors out.
      const onThisServer = (
        await toBackend((origin) =>
          callEndpoint(listDeployments, {}, { origin }),
        )
      ).filter((d) => d.serverId === deployment.serverId);
      const disagreeing = onThisServer.filter(
        (d) =>
          d.id !== deployment.id &&
          d.hostnames.length > 0 &&
          d.edge !== deployment.edge,
      );
      if (disagreeing.length > 0) {
        refuse(
          `this deployment's edge is ${deployment.edge}, but ${disagreeing
            .map((d) => `"${d.compositionId}" (${d.edge})`)
            .join(
              ", ",
            )} on the same server ${disagreeing.length === 1 ? "is" : "are"} not — ` +
            `the edge sets the server's firewall and Caddy's trusted proxies, so every site on it must use the same one.`,
        );
      }
      // The last refusal: a deploy secret the closure needs and the user has not
      // approved (for exactly its current value) stops converge here, before the
      // host is touched. Keys are printed; values never are.
      const secrets = await approvedSecretEnv(deployment.id);
      console.log(
        `  Secrets: ${
          secrets.length > 0 ? secrets.map((s) => s.key).join(", ") : "(none)"
        }`,
      );

      // A cloudflare edge's site block lets Cloudflare keep the HTML, which is
      // only safe where every ship can purge it, and only happens where the zone's
      // Cache Rule makes HTML eligible (written here when missing): no usable
      // token, no converge.
      const edgePurge = await resolveEdgeCache(target);
      const purgeFailures: string[] = [];
      if (edgePurge !== null) {
        console.log(
          `  Edge cache: HTML tagged ${edgePurge.tag}, purged after every converge and ship in ${edgePurge.zones
            .map((z) => z.name)
            .join(", ")}`,
        );
      }

      // The agents' read-only key (tier 1): minted on the first converge of any of
      // this server's sites, installed (and its denials self-tested) by every one.
      const inspectPublicKey = await ensureTierPublicKey(1, server.id);
      // Tiers 2 and 3 (windows the user signs with a passkey): their keys, and
      // the approver passkeys the box verifies a window against — main's own.
      // The approvers and the unexpired changes main applied, in ONE
      // snapshot: the box marks every one of those changes as taken (its file
      // already reflects them), so none can be replayed over a later one.
      const approverState = await withDb((db) =>
        db.transaction(
          async (tx) => ({
            approvers: await listApprovers(tx),
            changes: await listDeliverableApproverChanges(tx, new Date()),
          }),
          { isolationLevel: "repeatable read", accessMode: "read only" },
        ),
      );
      const windows = {
        serverId: server.id,
        sitePublicKey: await ensureTierPublicKey(2, server.id),
        rootOpPublicKey: await ensureTierPublicKey(3, server.id),
        rootOpComment: tierKeyComment(3, server.id),
        approvers: approverState.approvers,
        consumedApproverChanges: approverState.changes.map((c) => ({
          nonce: c.nonce,
          issuedAt: Math.floor(c.issuedAt.getTime() / 1000),
        })),
      };
      console.log(
        `  Windows: ${windows.approvers.filter((a) => a.role === "primary").length} approving passkey(s) on the box`,
      );
      // The link key (the box link, host-only reads and writes): minted the
      // same way, installed with a forward to every site's loopback port on
      // this server (this one's included even before its row is listed), and
      // checked from here once the script ran.
      const link = await ensureLinkKey(server.id);
      const loopbackPorts = linkPorts([
        deployment.loopbackPort,
        ...onThisServer.map((d) => d.loopbackPort),
      ]);

      await runScript(target, {
        script: convergeScript({
          install,
          hostnames: deployment.hostnames,
          loopbackPort: deployment.loopbackPort,
          edge: deployment.edge,
          sshPort: server.port,
          sshUser: server.sshUser,
          secretKeys: secrets
            .filter((s) => s.target === "app")
            .map((s) => s.key),
          boxSecretKeys: secrets
            .filter((s) => s.target === "box")
            .map((s) => s.key),
          inspectPublicKey,
          windows,
          link: { publicKey: link.publicKey, loopbackPorts },
          deployPublicKey: server.sshPublicKey,
        }),
        remoteName: `equin-converge-${composition}.sh`,
        timeoutMs: CONVERGE_MS,
        what: "converge",
        // Values travel ONLY here: the SSH session's stdin.
        stdin: secretEnvStdin(secrets),
        // A converge can change what the site renders (its env, its restart), so
        // the edge's copies go too.
        afterRun:
          edgePurge === null
            ? undefined
            : purgeAfterRun(edgePurge, purgeFailures),
      });
      refuseOnPurgeFailures(purgeFailures);

      // The link account, checked from this computer with its own key: what
      // the box link and host-query will do (a forward to each port), and what
      // the key must never do (run a command, forward anywhere else, listen).
      // It never fails the deploy: the box is already converged and the site
      // serves whatever the link's state, and what breaks the check is usually
      // the box's own sshd policy or the network, not the site. So a failure
      // is a loud warning naming the likely cause, and the box link's own state
      // (refused / unreachable) keeps showing it until it is fixed.
      const linkCheck = await verifyLinkAccess(
        linkSshTarget(server, link.privateKey, target.knownHostsLine),
        loopbackPorts,
      );
      if (linkCheck.kind === "ok") {
        console.log(
          `  Link:    ${LINK_ACCOUNT} forwards to ${loopbackPorts.join(", ")} only (checked)`,
        );
      } else {
        warnLinkCheck(server.name, linkCheck);
      }
      // Two hand-run first converges of this server can mint two keys at
      // once (ensureLinkKey): the box holds whichever script ran last, the
      // store whichever write landed last. Say so when this one lost.
      const stored = await readLinkKey(server.id);
      if (stored.kind !== "set" || stored.privateKey !== link.privateKey) {
        for (const line of [
          "",
          `!!! WARNING: the link key stored for ${server.name} is not the one this converge installed`,
          "!!!   (another converge of this server minted one at the same time).",
          `!!! Deploy one of its sites once more so the box and this computer agree.`,
          "",
        ]) {
          console.error(line);
        }
      }

      console.log(`\n[done] ${server.name} is converged for "${composition}".`);
      console.log(
        `  Ship a bundle: ./equin deploy ship ${composition} --server ${opts.server}`,
      );
    },
  );
};

/**
 * The link check's failure, as a warning block on stderr: what failed, the
 * sshd settings that usually cause it, and what stays down until it is fixed.
 */
function warnLinkCheck(
  serverName: string,
  verdict: Exclude<LinkAccessVerdict, { kind: "ok" }>,
): void {
  const what =
    verdict.kind === "unreachable"
      ? [
          `could not log in as ${LINK_ACCOUNT} with the link key (${verdict.failure}):`,
          verdict.stderr.trim(),
        ]
      : verdict.problems.map((p) => `- ${p}`);
  const lines = [
    "",
    `!!! WARNING: the link account on ${serverName} is not as designed.`,
    ...what.map((l) => `!!!   ${l}`),
    `!!! Likely causes: sshd's AllowUsers / AllowGroups / DenyUsers leave out ${LINK_ACCOUNT},`,
    "!!!   AllowTcpForwarding no (or DisableForwarding yes), a Match block, or the network.",
    "!!! Until it is fixed, this site's box link and its host-only reads (analytics,",
    "!!!   messages, mirrors) stay down. The site itself is deployed and serving.",
    "",
  ];
  for (const line of lines) console.error(line);
}

export default run;
