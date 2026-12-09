import { getConfig } from "@plugins/config_v2/server";
import {
  findProject,
  projectsConfig,
  type Project,
} from "@plugins/conversations/plugins/workspace/core";

/**
 * The registered project `id` names. Throws when none does — a project
 * removed from Settings after a task named it: the spec was checked when it
 * was set (`parseWorkspaceSpec`), so this is the registry changing under it,
 * and the message says so.
 */
export function projectOf(id: string): Project {
  const project = findProject(getConfig(projectsConfig).projects, id);
  if (!project) {
    throw new Error(
      `Project "${id}" is not registered any more (Settings → Config → projects): its repository is unknown here.`,
    );
  }
  return project;
}
