import { z } from "zod";
import { defineEndpoint } from "@plugins/infra/plugins/endpoints/core";
import { DeployRequestStateSchema } from "./requests";

/**
 * Ask main to have a site run at least `commit` (default: main's tip) —
 * `./equin deploy update <composition>`. Answers `live` when it already
 * does, else the filed request, which the drainer folds into one update run.
 *
 * Open to agents on main (`agentWrite: "deploy-request"`) because the body
 * can pick neither the code, the host nor the verb: only a commit `main`
 * already holds, shipped by the same `update` the Deploy app runs, behind the
 * same deploy gates and health gate.
 */
export const fileDeployRequest = defineEndpoint({
  route: "POST /api/deploy/requests",
  body: z.object({
    composition: z.string().min(1),
    /** A registered server id or name, when the composition is deployed on more than one. */
    server: z.string().min(1).optional(),
    /** A commit on main; default main's tip. */
    commit: z
      .string()
      .regex(/^[0-9a-f]{7,40}$/, "a commit sha (7–40 hex characters)")
      .optional(),
    /** The asking agent conversation, recorded on the request. */
    conversationId: z.string().min(1).max(80).optional(),
  }),
  response: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("live"),
      /** What the site runs, which holds the asked commit. */
      runningSha: z.string(),
      needSha: z.string(),
      hostnames: z.array(z.string()),
    }),
    z.object({
      kind: z.literal("filed"),
      request: DeployRequestStateSchema,
      needSha: z.string(),
      hostnames: z.array(z.string()),
    }),
  ]),
  internal: {
    why: "called by `./equin deploy update` from an agent's checkout; the Deploy app's own button is the run endpoint",
  },
  agentWrite: "deploy-request",
});

/** Turn a deployment's auto-update window on or off, or move it. */
export const setAutoUpdate = defineEndpoint({
  route: "PUT /api/deploy/deployments/:id/auto-update",
  body: z.object({
    enabled: z.boolean(),
    hour: z.number().int().min(0).max(23),
    zone: z.string().min(1),
  }),
});
