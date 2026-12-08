import { asPluginId } from "@plugins/framework/plugins/plugin-id/core";
import { Investigate } from "@plugins/primitives/plugins/launch/plugins/investigate/web";
import { DEPLOY_CATEGORY_ID } from "@plugins/apps/plugins/deploy/core";
import { deployRequests } from "../../core";

/**
 * A deploy request that failed, in the Requests list's Investigate action:
 * an agent briefed on the run that took it and its own words. A
 * `needs-approval` request is not a fault — the user approves it.
 */
export const investigateDeployRequests = Investigate.Register({
  owner: deployRequests,
  failed: (r) => r.status === "failed",
  noun: "deploy request",
  categoryId: DEPLOY_CATEGORY_ID,
  filedFrom: asPluginId("apps.deploy.deploy-requests"),
  subject: (r) => ({ kind: "deploy-request", id: r.id }),
  description: () =>
    "Launch an agent briefed on why this deploy request failed — the run that took it, its message verbatim, and where to dig.",
  brief: (r, userText) => {
    const extra = userText.trim();
    return [
      "## Investigate a failed deploy request",
      "",
      `Deploy request \`${r.id}\` (${r.source}${r.requestedBy === null ? "" : `, asked by \`${r.requestedBy}\``}) asked deployment \`${r.deploymentId}\` to run commit \`${r.needSha}\`. It ended \`failed\`${r.runId === null ? "" : ` with deploy run \`${r.runId}\``} after ${r.attempts} run(s).`,
      "",
      ...(r.message
        ? ["**Its message**, verbatim:", "", "```", r.message, "```", ""]
        : ["It recorded no message.", ""]),
      "**Where to dig**",
      "",
      "- the run itself: the site's History in the Deploy app, its transcript on the `deploy` log channel (Debug → Logs);",
      "- the drainer that settled the request: `plugins/apps/plugins/deploy/plugins/deploy-requests/server/internal/drain.ts` (`settleTaken` in its core decides failed vs put back);",
      "- the update sequence (converge → build → ship): `plugins/apps/plugins/deploy/plugins/deployments/server/internal/run-deploy.ts`.",
      "",
      "Find the root cause and say what it is. Fix it if the fix is clearly in this repo.",
      ...(extra ? ["", "## What the user asked for", "", extra] : []),
    ].join("\n");
  },
});
