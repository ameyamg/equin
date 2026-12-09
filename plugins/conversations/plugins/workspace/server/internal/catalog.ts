import { serveValue } from "@plugins/network/plugins/live/server";
import { getConfig, watchConfig } from "@plugins/config_v2/server";
import {
  WORKSPACE_KINDS,
  choiceKeyOf,
  projectsConfig,
  registeredProjects,
  workspaceCatalog,
  type Project,
  type WorkspaceChoice,
  type WorkspaceSpec,
} from "../../core";
import { ScratchProfile } from "./scratch-profile";

/**
 * Every workspace a task can name: the worktree, then one choice per scratch
 * profile, then one per registered project. A profile whose input has no
 * defaults (`{}` does not parse) is listed but `unavailable` — only its own
 * app can supply the input. Pure over the profile registry and `projects`.
 */
export function listWorkspaceChoices(
  projects: readonly Project[],
): WorkspaceChoice[] {
  const worktree = WORKSPACE_KINDS.worktree;
  const scratch = WORKSPACE_KINDS.scratch;
  const repo = WORKSPACE_KINDS.repo;
  const keyed = (spec: WorkspaceSpec) => ({ key: choiceKeyOf(spec), spec });
  return [
    {
      ...keyed({ kind: "worktree" }),
      kind: "worktree",
      label: worktree.label,
      icon: worktree.icon,
      description: worktree.description,
      capabilities: [...worktree.capabilities],
    },
    ...ScratchProfile.all().map((p): WorkspaceChoice => ({
      ...keyed({ kind: "scratch", profile: p.id, input: {} }),
      kind: "scratch",
      label: p.label,
      icon: scratch.icon,
      description: p.description,
      capabilities: [...scratch.capabilities],
      profile: {
        id: p.id,
        owner: ScratchProfile.ownerOf(p.id),
        mcpToolCount: p.mcpTools.length,
      },
      unavailable: p.inputSchema.safeParse({}).success
        ? undefined
        : "Needs input — started from its own app",
    })),
    ...registeredProjects(projects).map((p): WorkspaceChoice => ({
      ...keyed({ kind: "repo", project: p.id }),
      kind: "repo",
      label: p.name,
      icon: repo.icon,
      description: repo.description,
      capabilities: [...repo.capabilities],
      project: { path: p.path },
    })),
  ];
}

// External: the truth is the in-process registries (settled in the register
// phase) and the projects config, whose every change is notified.
export const workspaceCatalogServed = serveValue(workspaceCatalog, {
  source: "external",
  changes: "notified",
  loader: () => listWorkspaceChoices(getConfig(projectsConfig).projects),
  whileSubscribed: (_params, notify) => {
    const unwatch = watchConfig(projectsConfig, () => notify());
    return () => unwatch.dispose();
  },
});
