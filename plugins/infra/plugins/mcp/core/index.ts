// Web-safe: the catalog of what the MCP server hosts (Debug → MCP tools), and
// the MCP endpoint's contract (whoever hands an agent its MCP URL builds it
// from this route). Contributing a tool or the scope is `server/`.
export { MCP_UNATTACHED_ID, mcpRequest, mcpStream } from "./internal/endpoints";
export {
  MCP_SERVER_NAME,
  McpCatalogSchema,
  McpCatalogToolSchema,
  agentToolName,
  mcpCatalog,
} from "./internal/catalog";
export {
  MCP_HEALTH_MAX_DEGRADED,
  McpDegradedSchema,
  McpHealthSchema,
  mcpHealth,
} from "./internal/health";
export type { McpDegraded, McpHealth } from "./internal/health";
export type { McpCatalog, McpCatalogTool } from "./internal/catalog";
export { mcpPromptsConfig } from "./internal/prompts";
export {
  RUN_TOOL_RESUME_PARAM,
  formatRunStillRunning,
  readRunStillRunning,
} from "./internal/run-answer";
export type { RunStillRunning } from "./internal/run-answer";
