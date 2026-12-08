import { z } from "zod";
import { db } from "@plugins/database/server";
import { defineJob } from "@plugins/infra/plugins/jobs/server";
import { sshRun } from "@plugins/infra/plugins/ssh/server";
import { listDeliverableApproverChanges } from "@plugins/auth/plugins/privileged-access/server";
import { _deployServers } from "@plugins/apps/plugins/deploy/plugins/servers/server";
import { encodeApproversChange, NO_WINDOW } from "../../core";
import { tier3Target } from "./tier3-target";

/** The box's answer to a change it applied now, or had applied before. */
const APPLIED = /^ok (applied|already) nonce-[0-9a-f]{32}$/;

/**
 * Apply every approver change main applied, and that has not expired, on each
 * deployed box (`approvers <b64 auth>` through the tier-3 key: the box's gate
 * verifies the signature and applies it to its approvers file once). Each run
 * sends them all, oldest first — a box answers `ok already` for one it holds —
 * so a collapsed run or a retry is the same run. A box refuses a change older
 * than the last it applied, so a server stops at its first failure; the
 * others go on. A box main cannot reach before a change expires learns it at
 * its next deploy (converge rewrites its approvers file from main's table).
 */
export const approversPushJob = defineJob({
  name: "box-access.approvers-push",
  description:
    "Applies a passkey added or removed on main to every deployed site's box, so the box accepts the new passkey (or refuses the removed one) without waiting for the next deploy.",
  hold: "seconds",
  input: z.object({}),
  dedup: "singleton",
  event: z.object({ nonce: z.string() }).passthrough(),
  run: async () => {
    const changes = await listDeliverableApproverChanges(db, new Date());
    if (changes.length === 0) return;
    const servers = await db
      .select({ id: _deployServers.id })
      .from(_deployServers)
      // A user's own servers: a handful.
      .limit(200);
    const failures: string[] = [];
    for (const { id } of servers) {
      const target = await tier3Target(id);
      if (target.kind === "none") {
        console.warn(
          `[box-access] approver changes not pushed to ${id}: ${target.why} (tier 3 is not installed there; its next deploy writes its approvers file)`,
        );
        continue;
      }
      for (const change of changes) {
        const result = await sshRun(target.ssh, [
          encodeApproversChange(change.auth),
        ]);
        const answer = result.ok
          ? result.stdout.trim()
          : `${result.kind}: ${result.message}`;
        if (result.ok && APPLIED.test(answer)) continue;
        const stderr = result.stderr.trim();
        // A window-shell from before approver changes routes the request
        // nowhere and answers its no-window refusal for a bare command.
        const old = stderr.includes(
          `${NO_WINDOW}: this key runs a command only inside a window`,
        )
          ? " Its gate predates approver changes: the box needs a deploy for its gate to take them."
          : "";
        failures.push(
          `${target.name} (${id}) did not take ${change.nonce}: ${answer || "(no answer)"}${stderr ? `\n${stderr}` : ""}.${old} Unless it takes it before ${change.expiresAt.toISOString()}, it learns it at its next deploy.`,
        );
        // Order matters: the box refuses a change older than one it applied.
        break;
      }
    }
    if (failures.length > 0)
      throw new Error(
        `approver changes not applied on ${failures.length} server(s):\n${failures.join("\n")}`,
      );
  },
});
