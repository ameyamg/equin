import type { McpServer, ServerContext } from "@modelcontextprotocol/server";
import {
  answerThrowWith,
  standingResponse,
} from "@plugins/framework/plugins/http-router/core";
import {
  bodyMessages,
  hasHandshake,
  hasRequest,
  hasToolCall,
  hasToolsList,
  isListenOnly,
} from "./messages";
import { MCP_SERVER_NAME, MCP_UNATTACHED_ID } from "../../core";
import { runContribution } from "./isolate";
import type {
  McpConversationTool,
  McpTool,
  McpToolContext,
  McpToolResult,
} from "../../server";
import { recordMcpRequest } from "./health";
import { hintedThrow } from "./refusal-hint";
import { registry, scopeRegistry } from "../../server/internal/registry";
import {
  readToolsListed,
  recordToolsListed,
  type ToolsListing,
} from "../../server/internal/listed";
import { listingFingerprint } from "./fingerprint";
import { toolInputObject } from "./input-schema";
import { toolsInScope } from "./scope";
import { mcpSdk, type McpSdk } from "./sdk";
import { runtimeNamespace } from "@plugins/infra/plugins/runtime-identity/core";
import { withDeadline } from "@plugins/packages/plugins/deadline/core";
import { yieldMacrotask } from "@plugins/packages/plugins/macrotask-yield/core";

/**
 * The MCP route: answers one request, and records its outcome for the health
 * value (`mcp.health`) — a throw or a 5xx is the server failing its agents.
 * The throw is rethrown: recording it never absorbs it, and the router logs
 * and reports it. It is answered as a JSON-RPC error naming the call and its
 * cause (`mcpFailureResponse`) rather than the router's bare 500: the agent
 * reads the body, and "Internal server error" told it nothing (a 9 s Postgres
 * restart once failed every `browser_act` call that way, 2026-11-15).
 */
export function createMcpHandler(ports: McpPorts) {
  return async function handleMcpRequest(
    req: Request,
    params: Record<string, string>,
  ): Promise<Response> {
    const messages = await bodyMessages(req);
    let res: Response;
    try {
      res = await answerMcpRequest(req, params, messages, ports);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      recordMcpRequest({ ok: false, message: error.message });
      throw answerThrowWith(error, mcpFailureResponse(messages, error));
    }
    recordMcpRequest(
      res.status >= 500
        ? { ok: false, message: `Answered HTTP ${res.status}` }
        : { ok: true },
    );
    return res;
  };
}

/** What the request path writes outside itself. */
export interface McpPorts {
  /** Records what a `tools/list` answer to a conversation held. */
  recordListing(
    conversationId: string,
    listing: { tools: readonly string[]; fingerprint: string },
  ): Promise<void>;
  /** What was last listed to a conversation, `null` when none is recorded. */
  readListing(conversationId: string): Promise<ToolsListing | null>;
}

export const handleMcpRequest = createMcpHandler({
  recordListing: recordToolsListed,
  readListing: readToolsListed,
});

/** JSON-RPC's code for an error inside the server. */
const INTERNAL_ERROR = -32603;

/**
 * A failed request's answer: one JSON-RPC error per request it held (a batch
 * gets one each, a lone notification one with a null id), each naming what
 * was asked — the tool, for a `tools/call` — and the real cause.
 */
function mcpFailureResponse(
  messages: readonly unknown[],
  err: Error,
): Response {
  const requests = messages.flatMap((m) => {
    if (typeof m !== "object" || m === null) return [];
    const { id, method, params } = m as {
      id?: unknown;
      method?: unknown;
      params?: unknown;
    };
    if (id === undefined) return [];
    const tool = (params as { name?: unknown } | null | undefined)?.name;
    const what =
      method === "tools/call" && typeof tool === "string"
        ? `MCP tool "${tool}"`
        : `MCP request "${typeof method === "string" ? method : "?"}"`;
    return [{ id, what }];
  });
  const errors = (
    requests.length > 0 ? requests : [{ id: null, what: "MCP request" }]
  ).map(({ id, what }) => ({
    jsonrpc: "2.0",
    id,
    error: {
      code: INTERNAL_ERROR,
      message: `${what} failed: the equin server could not serve it: ${err.message}`,
    },
  }));
  return Response.json(errors.length === 1 ? errors[0] : errors, {
    status: 500,
  });
}

async function answerMcpRequest(
  req: Request,
  params: Record<string, string>,
  messages: readonly unknown[],
  ports: McpPorts,
): Promise<Response> {
  const conversationId = params.conversationId;
  if (!conversationId) {
    return new Response("Missing conversationId", { status: 400 });
  }
  const caller: McpCaller =
    conversationId === MCP_UNATTACHED_ID
      ? { kind: "unattached" }
      : { kind: "conversation", conversationId };

  // No standing stream: a GET (the 2025 eras' server-to-client stream, or a
  // 2024 client probing for its SSE transport) is refused as the spec says,
  // 405, so a client never takes the server for an older one.
  if (req.method !== "POST") return methodNotAllowed();

  const sdk = await mcpSdk();
  const { mounted, stale } =
    caller.kind === "unattached"
      ? { mounted: unattachedTools(), stale: false }
      : await conversationTools(caller.conversationId, messages, ports);
  const serverForRequest = () => {
    const server = newMcpServer(sdk);
    for (const { tool, description } of mounted) {
      mountTool(server, tool, description, caller);
    }
    return server;
  };

  // A tool call is answered as a stream opened at once (see `openedStream`);
  // everything else — initialize, a discover, a listing — as one JSON reply.
  const toolCall = hasToolCall(messages);
  const prelude = stale ? [TOOLS_LIST_CHANGED] : [];
  const answer = (await sdk.isLegacyRequest(req))
    ? await answerLegacy(req, serverForRequest(), sdk, toolCall)
    : await answerModern(req, serverForRequest, sdk, toolCall);
  if (isEventStream(answer.res)) {
    // The tool is still running: the server lives until its stream ends.
    const stream = openedStream(
      answer.res,
      prelude,
      answer.end,
      toolCallsOf(messages),
    );
    // A 2026-07-28 `subscriptions/listen` stream has no end of its own: every
    // Claude Code session holds one open and reopens it when it ends. Marked,
    // the gateway does not wait on it at a hot restart but cuts it at the
    // swap, and the client listens again on the backend now serving.
    return isListenOnly(messages) ? standingResponse(stream) : stream;
  }
  answer.end();
  return stale ? await withToolsListChanged(answer.res) : answer.res;
}

/** An answer, and what releases the request's server once it is sent. */
interface McpAnswer {
  res: Response;
  end: () => void;
}

/**
 * A 2025-era request (an `initialize`, or a request after one — no version in
 * its `_meta`): served statelessly by a transport of its own, as those
 * clients expect.
 */
async function answerLegacy(
  req: Request,
  server: McpServer,
  sdk: McpSdk,
  toolCall: boolean,
): Promise<McpAnswer> {
  const transport = new sdk.WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: !toolCall,
  });
  await server.connect(transport);
  const end = () => void server.close();
  try {
    return { res: await transport.handleRequest(req), end };
  } catch (err) {
    end();
    throw err;
  }
}

/**
 * A 2026-07-28 request — its version and the client's capabilities in its
 * own `_meta`, no handshake: served by the SDK's per-request handler, which
 * validates the request's headers against it, answers `server/discover`, and
 * refuses a version it does not speak naming those it does (so a client
 * retries with one instead of falling back blind).
 *
 * The handler answers its own failure as a bare 500 and hands the cause to
 * `onerror`, beside the refusals it answers 4xx (a client's error, never the
 * server's). A 5xx is the server failing: thrown, so it is reported and
 * answered naming its cause like every other.
 */
async function answerModern(
  req: Request,
  serverForRequest: () => McpServer,
  sdk: McpSdk,
  toolCall: boolean,
): Promise<McpAnswer> {
  const failures: Error[] = [];
  const handler = sdk.createMcpHandler(serverForRequest, {
    legacy: "reject",
    // `auto` answers one JSON reply unless the handler sends a message before
    // its result — none of ours does but a tool call, which streams anyway.
    // (`json` would warn on every request it is built for.)
    responseMode: toolCall ? "sse" : "auto",
    onerror: (err) => failures.push(err),
  });
  const res = await handler.fetch(req);
  const failure = failures[0];
  if (res.status >= 500 && failure !== undefined) throw failure;
  return { res, end: () => void handler.close() };
}

/** JSON-RPC's code for a server error, the SDK's for a refused method. */
const SERVER_ERROR = -32000;

function methodNotAllowed(): Response {
  return Response.json(
    {
      jsonrpc: "2.0",
      id: null,
      error: { code: SERVER_ERROR, message: "Method not allowed." },
    },
    { status: 405, headers: { allow: "POST" } },
  );
}

function isEventStream(res: Response): boolean {
  return (res.headers.get("content-type") ?? "").startsWith(
    "text/event-stream",
  );
}

/** A `tools/call` a stream answers: its JSON-RPC id and the tool it named. */
interface ToolCallRequest {
  id: unknown;
  tool: string;
}

/** Every `tools/call` among a request's messages. */
function toolCallsOf(messages: readonly unknown[]): ToolCallRequest[] {
  return messages.flatMap((m) => {
    if (typeof m !== "object" || m === null) return [];
    const { id, method, params } = m as {
      id?: unknown;
      method?: unknown;
      params?: unknown;
    };
    if (method !== "tools/call" || id === undefined) return [];
    const tool = (params as { name?: unknown } | null | undefined)?.name;
    return [{ id, tool: typeof tool === "string" ? tool : "?" }];
  });
}

/** A tool call whose stream is still open: cut it with a named answer. */
interface OpenToolCall {
  /** Answer every call the stream carries with `why`, then close it. */
  cut(why: (call: ToolCallRequest, ranMs: number) => string): Promise<void>;
}

/** Every tool-call stream this process has open. */
const openToolCalls = new Set<OpenToolCall>();

/**
 * Answer every tool call still running in this process with a JSON-RPC error
 * naming why it ends unanswered, and close its stream — resolved once each
 * answer is handed to the connection. The backend's shutdown calls it.
 *
 * No flaw: a process that stops cannot finish the calls it holds, and an
 * HTTP response cannot move to its successor. A hot restart gives the old
 * backend 30 s to finish its requests, then stops it; a call still running —
 * a browser call queued for a slot of the host-wide e2e pool — was cut with
 * the stream, and the agent read only Claude Code's "MCP server never
 * answered … the outcome is unknown" (att-1796734221, 2026-12-08: 110 s and
 * 226 s, cut by two main switches). Now it reads the cause.
 */
export async function cutOpenToolCalls(
  why: (call: ToolCallRequest, ranMs: number) => string,
): Promise<void> {
  await Promise.all([...openToolCalls].map((call) => call.cut(why)));
}

/**
 * How long a shutdown waits for the connections to take the answers. A bound
 * on a peer (the socket to the gateway), not on our own work: the shutdown
 * hooks after this one (the database's flushes) must not wait on a stalled
 * connection, and the answer is a few hundred bytes.
 */
const HAND_OVER_MS = 2_000;

/** The backend is stopping: answer every tool call it still runs, naming why. */
export async function answerOpenToolCallsAtShutdown(): Promise<void> {
  const backend = runtimeNamespace();
  const open = openToolCalls.size;
  await withDeadline(
    cutOpenToolCalls(
      ({ tool }, ranMs) =>
        `MCP tool "${tool}" got no answer: the equin backend running it (${backend}) shut down ${(ranMs / 1000).toFixed(0)} s into the call. ` +
        "Usually a restart onto a newer build (main restarts on every push), which gives a running call 30 s to finish, then stops it. " +
        "The call may still complete on its own (a browser_* call runs on in the agent-browser host): check what it did before repeating it.",
    ),
    HAND_OVER_MS,
    () =>
      new Error(
        `[mcp] shutting down: the connections did not take the answers of ${open} open tool call(s) within ${HAND_OVER_MS / 1000} s — those agents read "MCP server never answered"`,
      ),
  );
  // Taken from the stream is not yet on the socket: one event-loop turn lets
  // the server write it before the process exits.
  if (open > 0) await yieldMacrotask();
}

/** The comment that opens a tool call's stream; clients skip SSE comments. */
const STREAM_OPENED = ": tool call running\n\n";

/**
 * A tool call's SSE answer, opened before the tool finishes: a comment
 * written at once, then `prelude` (a `list_changed` notice when the client's
 * list is stale), then the transport's own events (its keep-alive comments
 * every 15 s and the reply), closed once the reply is written.
 *
 * Why: Claude Code abandons an HTTP MCP request whose response has not begun
 * within 60 s (its fetch wrapper's first-byte timeout — `MCP_TIMEOUT` /
 * `MCP_TOOL_TIMEOUT` raise it), answering the agent a bare "The operation
 * timed out." while the tool runs on for nobody. A JSON answer begins only
 * when the tool is done, so every tool past 60 s died that way — browser calls
 * queued behind e2e scripts for a drive slot (task-1796058139-kjwp9h).
 * Begun at once, a call is bounded by the client's tool-call timeout and by
 * the tool's own deadlines, which name what they waited on.
 *
 * `onEnd` runs once, when the stream ends, fails or the client drops it.
 * While open, the stream is listed in `openToolCalls`, so a shutdown answers
 * `calls` instead of leaving them unanswered (`cutOpenToolCalls`).
 */
function openedStream(
  res: Response,
  prelude: readonly object[],
  onEnd: () => void,
  calls: readonly ToolCallRequest[],
): Response {
  const startedAt = performance.now();
  let ended = false;
  const end = () => {
    if (ended) return;
    ended = true;
    openToolCalls.delete(open);
    onEnd();
  };
  /** Set by a cut: the answers still to hand over, then the stream closes. */
  let cutAnswers: Uint8Array | null = null;
  let delivered: () => void = () => {};
  /** Wakes the read a pull is waiting on, so a cut need not wait for the tool. */
  let wakePull: (() => void) | null = null;
  const open: OpenToolCall = {
    cut(why) {
      const ranMs = performance.now() - startedAt;
      cutAnswers = new TextEncoder().encode(
        calls
          .map(
            (call) =>
              `event: message\ndata: ${JSON.stringify({
                jsonrpc: "2.0",
                id: call.id,
                error: { code: SERVER_ERROR, message: why(call, ranMs) },
              })}\n\n`,
          )
          .join(""),
      );
      const handedOver = new Promise<void>((resolve) => {
        delivered = resolve;
      });
      wakePull?.();
      return handedOver;
    },
  };
  const source = res.body;
  if (source === null) {
    end();
    return res;
  }
  // A listen stream carries no call: nothing to answer (the gateway cuts it
  // at the swap anyway).
  if (calls.length > 0) openToolCalls.add(open);
  const reader = source.getReader();
  const head = new TextEncoder().encode(
    STREAM_OPENED +
      prelude
        .map(
          (message) => `event: message\ndata: ${JSON.stringify(message)}\n\n`,
        )
        .join(""),
  );
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(head);
    },
    async pull(controller) {
      try {
        const next =
          cutAnswers === null
            ? await new Promise<Awaited<ReturnType<typeof reader.read>> | null>(
                (resolve, reject) => {
                  wakePull = () => resolve(null);
                  reader.read().then(resolve, reject);
                },
              )
            : null;
        wakePull = null;
        if (cutAnswers !== null && next?.done !== true) {
          // Whatever the tool sent before the cut still goes first; its
          // reply, if it ever comes, goes nowhere. (A stream already done
          // carried every reply: it closes below, unanswered twice.)
          if (next !== null) controller.enqueue(next.value);
          controller.enqueue(cutAnswers);
          controller.close();
          end();
          delivered();
          void reader.cancel("the backend is shutting down");
          return;
        }
        if (next === null) throw new Error("a pull woken with no cut");
        const { done, value } = next;
        if (done) {
          controller.close();
          end();
          delivered();
          return;
        }
        controller.enqueue(value);
      } catch (err) {
        end();
        delivered();
        throw err;
      }
    },
    async cancel(reason) {
      try {
        await reader.cancel(reason);
      } finally {
        end();
        // The client is gone: nobody is left to answer.
        delivered();
      }
    },
  });
  return new Response(body, { status: res.status, headers: res.headers });
}

/** The notice that makes a client ask for `tools/list` again. */
const TOOLS_LIST_CHANGED = {
  jsonrpc: "2.0",
  method: "notifications/tools/list_changed",
} as const;

/**
 * A JSON answer (a request that is no tool call: those already stream, the
 * notice going in their `openedStream` prelude) re-sent as the
 * streamable-HTTP spec's other form of a POST's
 * answer: an SSE stream carrying `notifications/tools/list_changed`, then the
 * reply's messages, closed once they are written. A client keeps the tool list
 * it got at connect; this is how a stateless server (no session, no standing
 * GET stream to push on) tells it the list moved — Claude Code re-lists at
 * once and the agent can call a tool shipped or granted since it connected.
 * Only a 200 JSON answer is a reply to carry it on (an accepted notification
 * is a bodiless 202, an error status the transport's own refusal); anything
 * else is answered as is. The client's POST accepts the stream form: the
 * transport refused it otherwise (406) and that refusal is answered as is.
 */
async function withToolsListChanged(res: Response): Promise<Response> {
  const type = res.headers.get("content-type") ?? "";
  if (res.status !== 200 || !type.startsWith("application/json")) return res;
  const body = (await res.json()) as unknown;
  const replies = Array.isArray(body) ? body : [body];
  const events = [TOOLS_LIST_CHANGED, ...replies]
    .map((message) => `event: message\ndata: ${JSON.stringify(message)}\n\n`)
    .join("");
  const headers = new Headers(res.headers);
  headers.set("content-type", "text/event-stream");
  headers.set("cache-control", "no-cache, no-transform");
  headers.delete("content-length");
  return new Response(events, { status: 200, headers });
}

/**
 * Who a request is for: a conversation equin launched, or a session it did not
 * (`MCP_UNATTACHED_ID` — a `claude` started in a terminal).
 */
export type McpCaller =
  { kind: "conversation"; conversationId: string } | { kind: "unattached" };

interface MountedTool {
  tool: McpTool;
  description: string;
}

/**
 * An unattached session's tools: exactly those declared `unattached: true`.
 * No scope resolver, gate or live description runs — each is a function of a
 * conversation, and an unattached tool may declare none of them.
 */
function unattachedTools(): MountedTool[] {
  return [...registry.values()]
    .filter((tool) => tool.unattached === true)
    .map((tool) => ({ tool, description: tool.description }));
}

/**
 * A conversation's tools: its scope, then each tool's own `when` — and whether
 * its client's list is stale: what it was last listed (each tool's name, fixed
 * description and input schema, as one fingerprint) differs from these, or
 * none is recorded, so the answer tells it to re-list.
 */
async function conversationTools(
  conversationId: string,
  messages: readonly unknown[],
  ports: McpPorts,
): Promise<{ mounted: MountedTool[]; stale: boolean }> {
  // What the client holds, read beside the scope and the gates rather than
  // after them. Never rejects (`runContribution`), so a scope that throws
  // leaves no unhandled read behind.
  const held = askHeldListing(conversationId, messages, ports);

  // The conversation's scope: a scratch profile sees exactly its allowlist;
  // everyone else every tool reserved for no profile.
  const ctx = { conversationId };
  const scope = scopeRegistry.resolver
    ? await scopeRegistry.resolver(ctx)
    : { kind: "default" as const };

  // Live description sections likewise render only for the request that lists
  // the tools; a tool call never pays for them.
  const listing = hasToolsList(messages);
  const descriptions = listing ? await renderDescriptions(ctx) : null;

  // Per-conversation visibility: first the scope, then each tool's own `when`.
  // A tool either says no to is never registered on this request's server, so
  // it is absent from tools/list and a call to it is an unknown-tool error. The
  // gates run in parallel. A gate that throws hides only its own tool (fail
  // closed) and is reported; every other tool is unaffected.
  const tools = toolsInScope(registry, scope);
  const gates = await Promise.all(
    tools.map(async (tool) => {
      const when = tool.when;
      if (!when) return { ok: true as const, value: true };
      return await runContribution(`tool "${tool.name}" when`, () => when(ctx));
    }),
  );
  const mounted = tools.filter((_, i) => {
    const gate = gates[i];
    return gate !== undefined && gate.ok && gate.value;
  });
  // What this listing hands the client is what the session holds until it
  // reconnects: recorded, so a stop gate demands only a tool the agent has
  // (`toolCallableBy`). A failed record is reported and leaves the listing
  // served: the gates then read this conversation's previous listing, or
  // none (and spare it).
  const names = mounted.map((tool) => tool.name);
  const fingerprint = listingFingerprint(mounted);
  if (listing) {
    await runContribution("listed-tools record", () =>
      ports.recordListing(conversationId, { tools: names, fingerprint }),
    );
  }
  return {
    mounted: mounted.map((tool) => ({
      tool,
      description: descriptions?.get(tool.name) ?? tool.description,
    })),
    // A gate that threw hid its tool from this request only: what the
    // conversation should see is unknown, so it is no reason to re-list.
    stale: gates.every((gate) => gate.ok) && isStale(await held, fingerprint),
  };
}

/**
 * The listing this request's answer may have to correct, read when it should
 * be: the messages hold a request that is neither a listing (its answer IS the
 * fresh list) nor a handshake — `initialize` or `server/discover` (the
 * client lists right after). `skip` then
 * otherwise; a failed read is reported and is `skip` too — the answer is still
 * served, without a notice. `null` is no recorded listing (a session that
 * connected before the record existed — re-listing records it).
 */
async function askHeldListing(
  conversationId: string,
  messages: readonly unknown[],
  ports: McpPorts,
): Promise<ToolsListing | null | "skip"> {
  if (!hasRequest(messages) || hasToolsList(messages)) return "skip";
  if (hasHandshake(messages)) return "skip";
  const outcome = await runContribution("listed-tools read", () =>
    ports.readListing(conversationId),
  );
  return outcome.ok ? outcome.value : "skip";
}

/** Whether the client holds another listing than `fingerprint`: none is
 * recorded, or one recorded before fingerprints were (`null`), counts as
 * another. Never when the read was skipped. */
function isStale(
  held: ToolsListing | null | "skip",
  fingerprint: string,
): boolean {
  if (held === "skip") return false;
  return held === null || held.fingerprint !== fingerprint;
}

/**
 * The server every MCP request (and the catalog's listing) runs on. It sends
 * no server instructions: Claude Code cuts them at 4,096 characters, silently.
 * How to use a tool belongs in its description; context about the agent and
 * its task is a `SystemPrompt.Section` (conversations/system-prompt).
 */
export function newMcpServer(sdk: McpSdk): McpServer {
  return new sdk.McpServer({ name: MCP_SERVER_NAME, version: "0.0.1" });
}

/** Registers one tool on a server, the one way both the request path and the
 * catalog's listing do, so the catalog lists exactly what agents receive. */
export function mountTool(
  server: McpServer,
  tool: McpTool,
  description: string,
  caller: McpCaller,
): void {
  // The request path mounts only `unattached: true` tools for an unattached
  // caller; reaching this is a bug in it, never an agent's doing.
  if (caller.kind === "unattached" && tool.unattached !== true) {
    throw new Error(
      `MCP tool "${tool.name}" needs a conversation, but was mounted for an unattached session`,
    );
  }
  server.registerTool(
    tool.name,
    { description, inputSchema: toolInputObject(tool) },
    (args: Record<string, unknown>, ctx: ServerContext) =>
      callTool(tool, args, caller, toolUseIdOf(ctx.mcpReq._meta)),
  );
}

/** Runs one tool's handler, a refusal it throws carrying the user's
 * refusal hint (`hintedThrow`). */
async function callTool(
  tool: McpTool,
  args: Record<string, unknown>,
  caller: McpCaller,
  toolUseId: string | null,
): Promise<McpToolResult> {
  try {
    return await runHandler(tool, args, caller, toolUseId);
  } catch (err) {
    throw hintedThrow(err);
  }
}

/** Runs one tool's handler with the context its kind declares. */
async function runHandler(
  tool: McpTool,
  args: Record<string, unknown>,
  caller: McpCaller,
  toolUseId: string | null,
): Promise<McpToolResult> {
  if (tool.unattached === true) {
    const conversationId =
      caller.kind === "conversation" ? caller.conversationId : null;
    return await tool.handler(args, { conversationId, toolUseId });
  }
  if (caller.kind === "unattached") {
    throw new Error(
      `MCP tool "${tool.name}" needs a conversation, but was called by an unattached session`,
    );
  }
  return await tool.handler(args, {
    conversationId: caller.conversationId,
    toolUseId,
  });
}

/** Where Claude Code names the tool call a `tools/call` request answers. */
const TOOL_USE_ID_META = "claudecode/toolUseId";

/** The request's tool-use id, when its client sent one. */
function toolUseIdOf(meta: unknown): string | null {
  if (typeof meta !== "object" || meta === null) return null;
  const id = (meta as Record<string, unknown>)[TOOL_USE_ID_META];
  return typeof id === "string" && id !== "" ? id : null;
}

/**
 * Every tool's description with its live section appended — keyed by tool
 * name, for the tools that declare one. Rendered in parallel; a throwing
 * render fails only its own tool's section — reported, and the tool listed
 * with a notice that its live section is missing.
 */
async function renderDescriptions(
  ctx: McpToolContext,
): Promise<Map<string, string>> {
  const live = [...registry.values()].filter(
    (
      t,
    ): t is McpConversationTool &
      Required<Pick<McpConversationTool, "liveDescription">> =>
      t.liveDescription !== undefined,
  );
  const sections = await Promise.all(
    live.map(async (t) => {
      const outcome = await runContribution(
        `tool "${t.name}" live description`,
        () => t.liveDescription(ctx),
      );
      return outcome.ok
        ? outcome.value
        : `(This tool's live section failed to render (${outcome.message}) and has been reported.)`;
    }),
  );
  const out = new Map<string, string>();
  live.forEach((tool, i) => {
    const section = sections[i];
    if (section !== null && section !== undefined && section.trim() !== "") {
      out.set(tool.name, `${tool.description}\n\n${section}`);
    }
  });
  return out;
}
