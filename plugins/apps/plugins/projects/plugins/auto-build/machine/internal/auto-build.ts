import { getConfig, watchConfig } from "@plugins/config_v2/server";
import {
  findProject,
  projectsConfig,
  registeredProjects,
  type Project,
} from "@plugins/conversations/plugins/workspace/core";
import {
  awaitProjectRun,
  latestMainBuild,
  readProjectFile,
  startProjectRun,
} from "@plugins/conversations/plugins/workspace/plugins/repo/plugins/project-runs/machine";
import type { ProjectRunId } from "@plugins/conversations/plugins/workspace/plugins/repo/plugins/project-runs/core";
import { watchMainHead } from "@plugins/apps/plugins/projects/plugins/family/machine";
import { GIT } from "@plugins/infra/plugins/paths/server";
import { spawnCaptured } from "@plugins/infra/plugins/spawn/core";
import { createKeyedCoalescer } from "@plugins/packages/plugins/coalesce/core";
import { defineLogSink } from "@plugins/primitives/plugins/log-channels/server";
import { decideAutoBuild } from "./decide";

const autoBuildLog = defineLogSink({
  id: "projects-auto-build",
  description:
    "Registered projects' auto-build: each decision to build a project's app on main (and why not), and the run it started.",
});

/** A wedge-breaker for one small metadata command (the repo workspace's git ceiling). */
const GIT_TIMEOUT_MS = 120_000;

async function git(root: string, args: readonly string[]) {
  return spawnCaptured([GIT, "-C", root, ...args], {
    timeoutMs: GIT_TIMEOUT_MS,
    wait: { layer: `git:${args[0] ?? ""}` },
  });
}

/** The project's own checkout: the branch it is on and its HEAD. */
async function checkoutHead(
  root: string,
): Promise<{ branch: string; sha: string }> {
  const sha = await git(root, ["rev-parse", "HEAD"]);
  if (sha.exitCode !== 0)
    throw new Error(
      `git rev-parse HEAD in ${root} failed (${sha.ended}): ${sha.stderr.trim()}`,
    );
  const branch = await git(root, ["symbolic-ref", "--short", "-q", "HEAD"]);
  return {
    sha: sha.stdout.trim(),
    branch: branch.exitCode === 0 ? branch.stdout.trim() : "a detached HEAD",
  };
}

/** Runs already awaited, so a re-decide while one runs adds no second wait. */
const awaited = new Set<string>();

/** Decide again for `projectId` once run `runId` has ended. */
function afterRun(runId: ProjectRunId, projectId: string): void {
  if (awaited.has(runId)) return;
  awaited.add(runId);
  void awaitProjectRun(runId, null)
    .finally(() => awaited.delete(runId))
    .then(() => converging.trigger(projectId));
}

/**
 * One convergence pass for a project: decide (`decideAutoBuild`) from its
 * manifest, its checkout's HEAD and its latest build on main, and act — start
 * the build (`auto`, background lane, through the project runner: the same
 * grant, op, row and failure report as a person's Build), or wait out the one
 * in flight and decide again when it ends.
 */
async function converge(projectId: string): Promise<void> {
  const project: Project | undefined = findProject(
    getConfig(projectsConfig).projects,
    projectId,
  );
  if (project === undefined) return;
  const file = await readProjectFile(project.path);
  if (file.kind !== "ok") {
    // missing: a workspace-only repository; invalid: its page says why.
    return;
  }
  const latest = await latestMainBuild(project.id);
  const decision = decideAutoBuild({
    buildCommand: file.manifest.app?.build ?? null,
    checkout: await checkoutHead(project.path),
    latest:
      latest === null
        ? null
        : {
            id: latest.id,
            headSha: latest.headSha,
            finished: latest.finishedAt !== null,
          },
  });
  switch (decision.kind) {
    case "idle":
      return;
    case "await":
      afterRun(decision.runId, project.id);
      return;
    case "build": {
      const started = await startProjectRun(
        {
          project,
          checkout: project.path,
          target: "main",
          purpose: "auto",
          command: decision.command,
          attemptId: null,
          conversationId: null,
          lane: "background",
        },
        { join: true },
      );
      if (started.kind === "refused") {
        autoBuildLog.publish(
          `${project.id}: not built at ${decision.sha}: ${started.reason}`,
        );
        return;
      }
      autoBuildLog.publish(
        `${project.id}: ${started.kind === "started" ? "building" : "joined the build running"} at ${decision.sha} (run ${started.run.id})`,
      );
      afterRun(started.run.id, project.id);
      return;
    }
  }
}

/** One pass per project at a time; triggers mid-pass fold into one more. */
const converging = createKeyedCoalescer<string>({
  name: "projects.auto-build",
  rootEntry: "projects.auto-build",
  run: (projectId) => converge(projectId),
});

let stopLoop: (() => void) | undefined;

/**
 * Start the auto-build loop: hear every registered project's `main` moving
 * (and the projects config changing — it calls back once at once, the boot
 * edge) and converge that project. Stopped by `stopAutoBuild`.
 */
export function startAutoBuild(): void {
  stopLoop?.();
  stopLoop = watchProjectMains();
}

/** Stop hearing the projects (shutdown). Runs already started go on. */
export function stopAutoBuild(): void {
  stopLoop?.();
  stopLoop = undefined;
}

function watchProjectMains(): () => void {
  let heads = new Map<string, () => void>();
  let disposed = false;
  const arm = () => {
    const next = new Map<string, () => void>();
    for (const project of registeredProjects(
      getConfig(projectsConfig).projects,
    )) {
      const key = `${project.id}\0${project.path}`;
      const kept = heads.get(key);
      if (kept !== undefined) {
        next.set(key, kept);
        heads.delete(key);
      } else {
        let release: (() => void) | undefined;
        let dropped = false;
        void watchMainHead(project.path, () =>
          converging.trigger(project.id),
        ).then((r) => {
          if (dropped || disposed) r();
          else release = r;
        });
        next.set(key, () => {
          dropped = true;
          release?.();
        });
      }
      converging.trigger(project.id);
    }
    for (const release of heads.values()) release();
    heads = next;
  };
  const config = watchConfig(projectsConfig, arm);
  return () => {
    disposed = true;
    config.dispose();
    for (const release of heads.values()) release();
    heads = new Map();
  };
}
