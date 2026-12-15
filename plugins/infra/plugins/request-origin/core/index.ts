// Leaf by contract: string literals and one `Request` header read. Never add a
// `node:*` import or a db edge here — the `e2e` runtime and browser-reachable
// code both import this barrel, and either would break them at module eval.
export {
  ORIGIN_HEADER,
  ORIGIN_SOURCE_HEADER,
  ORIGIN_CLIENT_HEADER,
  AGENT_MARK_HEADER_NAMES,
  AGENT_ORIGIN,
  UNREVERTED_WRITE_HEADER,
  originOf,
  systemOrigin,
  agentOriginHeaders,
  pageOrigin,
  markAgentContext,
  agentBrowserMark,
  agentSessionBrowserSource,
  requestClientKey,
  parseRequestClientKey,
  AGENT_SOCKET_PARAM,
  agentMarkedSocketUrl,
} from "./internal/origin";
export type {
  WriteOrigin,
  PageOrigin,
  RequestClient,
  AgentMarkableContext,
  AgentBrowserMark,
} from "./internal/origin";
