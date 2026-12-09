import type { LaunchFragment } from "@plugins/conversations/plugins/workspace/server";

/**
 * A repo session's launch, beyond the runtime's own options. Pure.
 *
 * - setting sources `user` + `project` + `local`: the checkout is the
 *   repository's own, so its `CLAUDE.md`, `.claude/settings.json` and local
 *   settings load as they would for anyone working in it; the user's own
 *   `~/.claude` applies too.
 * - the app's MCP server for this conversation (`land`, `exit_clean`, the
 *   task tools), not strictly: a repository's own `.mcp.json` servers stay.
 * - guards carried by the launch, rooted at the launching backend's checkout:
 *   the repository has no copy of this app's agent policy, so the launch's
 *   policy hooks are the agent's guards, as for a scratch workspace.
 */
export function repoLaunchFragment(opts: {
  mcpUrl: string;
  guardsRoot: string;
}): LaunchFragment {
  return {
    settingSources: ["user", "project", "local"],
    mcpServers: { equin: { type: "http", url: opts.mcpUrl } },
    strictMcpConfig: false,
    guards: { from: "launch", root: opts.guardsRoot },
    settings: {},
  };
}
