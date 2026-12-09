import { getConfig } from "@plugins/config_v2/server";
import {
  findProject,
  projectsConfig,
  type Project,
  type WorkspaceSpec,
} from "../../core";
import { ScratchProfile } from "./scratch-profile";

/**
 * Validates (and normalizes) a NEW attempt's workspace spec, before anything
 * is written: an unknown scratch profile, an input its profile refuses, or a
 * project no longer registered (`projectsConfig`) throws here. What it
 * returns is what the attempt row stores.
 *
 * Pure over the in-process scratch-profile registry and the projects config,
 * so it runs on every host — a task's workspace is set (and refused) where
 * the task is filed, which needs no computer; only launching in it does.
 */
export function parseWorkspaceSpec(spec: WorkspaceSpec): WorkspaceSpec {
  return parseWorkspaceSpecAgainst(
    spec,
    () => getConfig(projectsConfig).projects,
  );
}

/**
 * {@link parseWorkspaceSpec} over a given project list — read only for a
 * repo spec, so the other kinds need no config.
 */
export function parseWorkspaceSpecAgainst(
  spec: WorkspaceSpec,
  projects: () => readonly Project[],
): WorkspaceSpec {
  switch (spec.kind) {
    // A worktree is fully described by its kind.
    case "worktree":
      return spec;
    case "scratch": {
      const profile = ScratchProfile.get(spec.profile);
      return {
        kind: "scratch",
        profile: spec.profile,
        input: profile.inputSchema.parse(spec.input),
      };
    }
    case "repo": {
      if (!findProject(projects(), spec.project)) {
        throw new Error(
          `Unknown project "${spec.project}": no repository is registered under that id (Settings → Config → projects, or Add a repository… in the Workspace pill)`,
        );
      }
      return { kind: "repo", project: spec.project };
    }
  }
}
