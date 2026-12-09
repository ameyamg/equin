import { z } from "zod";
import { defineEndpoint } from "@plugins/infra/plugins/endpoints/core";
import { WorkspaceSpecSchema } from "@plugins/conversations/plugins/workspace/core";

export const AddProjectBodySchema = z.object({
  /** The repository's folder: absolute, the top level of its git work tree. */
  path: z.string().min(1),
  /** What the Workspace pill calls it; blank: the folder's name. */
  name: z.string(),
});
export type AddProjectBody = z.infer<typeof AddProjectBodySchema>;

export const AddProjectResponseSchema = z.object({
  /** The new project's workspace — what the caller selects. */
  spec: WorkspaceSpecSchema,
});

/**
 * Register an external repository as a project agents can run in (a `repo`
 * workspace choice). The folder is checked before anything is written — a git
 * work tree's top level, with a `main` branch, not this app's own checkout,
 * not registered already — each refusal a 4xx naming why. Answers the new
 * choice's spec. Desktop-only: the checks read the computer's disk.
 */
export const addProjectEndpoint = defineEndpoint({
  route: "POST /api/workspace/projects",
  // The handler writes projectsConfig through config_v2's setConfig with the
  // request's origin, which records an agent's write into config's ledger.
  agentReverted: true,
  body: AddProjectBodySchema,
  response: AddProjectResponseSchema,
  needsMachine: { feature: "Adding a repository" },
});
