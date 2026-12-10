import type { MachinePluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { Workspace } from "@plugins/conversations/plugins/workspace/server";
import { ensureDirTrusted } from "@plugins/conversations/plugins/workspace/plugins/scratch/core";
import { addProjectEndpoint } from "../core";
import { repoWorkspacesDir } from "../data-dirs";
import { handleAddProject } from "./internal/add-project-endpoint";
import { unlandedWorkGate } from "./internal/exit-gate";
import { landTool } from "./internal/land-tool";
import { repoLandJob } from "./internal/land-run";
import { projectProtocolSection } from "./internal/protocol-section";
import { repoReapJob } from "./internal/reap-job";
import { repoWorkspace } from "./internal/repo-workspace";

export default {
  description:
    "The repo workspace: a conversation runs in its own git worktree of a registered external repository (`state/repo-workspaces/<attemptId>`, on claude-web/<attemptId> from the repository's main) — no DB fork, install or equin build; launched with the repository's own CLAUDE.md and settings, the app's MCP server and the launch's guards. The land MCP tool (repo conversations only, an Mcp.runTool: it waits on the land's own supervised run, workspace.repo-land, answering its land id to wait on again while it runs or when the backend switches) squashes the checkout into one commit, rebases it onto main, runs the repository's declared `check` (.equin/project.json) through the project runner (project-runs) and fast-forwards main, one land per repository at a time (a host-wide lock), recording the attempt's landed delivery and stamping the check's run with the landed commit. The project-protocol system-prompt section tells a repo conversation's agent the manifest, its declared commands, run_project_command, the structured-result contract and land. exit_clean is refused while the checkout holds unlanded work; the workspace.repo-reap job removes a checkout a week after its task is done or dropped, keeping (and logging) one with unlanded work. POST /api/workspace/projects registers a repository after checking it (a git work tree's top level with a main branch, not this app's own, not registered yet).",
  register: [
    Workspace.define(repoWorkspace),
    landTool,
    repoLandJob,
    repoReapJob,
  ],
  contributions: [unlandedWorkGate, projectProtocolSection],
  httpRoutes: {
    [addProjectEndpoint.route]: handleAddProject,
  },
  // Before any repo spawn can run: an untrusted root would hold every repo
  // session at Claude Code's trust dialog (`prepare` asserts it).
  onReady: async () => {
    await ensureDirTrusted(repoWorkspacesDir.path);
  },
} satisfies MachinePluginDefinition;
