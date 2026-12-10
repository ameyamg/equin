import { scope, tool } from "./mcp";
import { runTool } from "./run-tool";

/**
 * The MCP contribution API: `Mcp.tool` (a tool), `Mcp.runTool` (a tool whose
 * work is a run that outlives the request — the framework owns the wait) and
 * `Mcp.scope` (THE scope resolver). Each returns a registration token listed
 * in the plugin's `register`.
 */
export const Mcp = { tool, runTool, scope };
