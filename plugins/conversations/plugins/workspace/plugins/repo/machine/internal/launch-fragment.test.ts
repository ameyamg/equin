import { expect, test } from "bun:test";
import { repoLaunchFragment } from "./launch-fragment";

test("a repo launch loads the repository's own settings, adds the app's MCP server non-strictly, and carries the guards", () => {
  expect(
    repoLaunchFragment({ mcpUrl: "http://x/api/mcp/c", guardsRoot: "/app" }),
  ).toEqual({
    settingSources: ["user", "project", "local"],
    mcpServers: { equin: { type: "http", url: "http://x/api/mcp/c" } },
    strictMcpConfig: false,
    guards: { from: "launch", root: "/app" },
    settings: {},
  });
});
