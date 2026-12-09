import { setConfig, getConfig } from "@plugins/config_v2/server";
import { implementMachine } from "@plugins/infra/plugins/endpoints/machine";
import { HttpError } from "@plugins/infra/plugins/endpoints/server";
import { originOf } from "@plugins/infra/plugins/request-origin/core";
import { REPO_ROOT } from "@plugins/infra/plugins/paths/plugins/repo-root/core";
import { projectsConfig } from "@plugins/conversations/plugins/workspace/core";
import { addProjectEndpoint } from "../../core";
import { addProject } from "./projects";

/** POST /api/workspace/projects: check the folder, register it, answer its spec. */
export const handleAddProject = implementMachine(
  addProjectEndpoint,
  async ({ body, req }) => {
    const writer = originOf(req);
    const outcome = await addProject(body, {
      read: () => getConfig(projectsConfig).projects,
      write: (next) => setConfig(projectsConfig, "projects", next, { writer }),
      appRepoRoot: REPO_ROOT,
    });
    if (outcome.kind === "refused") {
      throw new HttpError(outcome.status, outcome.reason);
    }
    return { spec: outcome.spec };
  },
);
