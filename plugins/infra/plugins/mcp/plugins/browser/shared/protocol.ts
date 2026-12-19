import { z } from "zod";

/**
 * The wire between a backend and the agent-browser host (`bin/host.ts`): one
 * HTTP server on a Unix socket in the host's data dir. Bump on any change to
 * the routes or bodies below — a backend never talks to a host speaking
 * another protocol. The one exception is an ADDED read route whose absence the
 * backend reads as an answer (a 404 it handles), so adding it does not lock
 * every other checkout out of the running host; a REMOVED route no backend
 * calls any more needs no bump either.
 */
export const HOST_PROTOCOL = 2;

/** Files in the host's data dir (`data-dirs`). */
export const HOST_FILES = {
  socket: "host.sock",
  pid: "host.pid",
  lock: "host.lock",
  status: "status.json",
} as const;

/** The origin a request over the socket carries; the socket is the address. */
export const HOST_ORIGIN = "http://agent-browser";

/**
 * What a conversation's routes (`/agents/…`) resolve against: the deploy its
 * checkout's last build registered, or nothing yet. An unbuilt checkout still
 * browses — absolute URLs work — and only a route is refused.
 */
export const HostTargetSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("deploy"),
    /** `http://<namespace>.localhost:<port>`, no trailing slash. */
    origin: z.string(),
    namespace: z.string(),
  }),
  z.object({
    kind: z.literal("unbuilt"),
    /** The checkout no build has registered a deploy for. */
    checkout: z.string(),
  }),
]);
export type HostTarget = z.infer<typeof HostTargetSchema>;

export const HostCallBodySchema = z.object({
  conversationId: z.string().min(1),
  target: HostTargetSchema,
  tool: z.string(),
  args: z.unknown(),
});
export type HostCallBody = z.infer<typeof HostCallBodySchema>;

export const HostCloseBodySchema = z.object({
  conversationId: z.string().min(1),
});

export const HostShutdownBodySchema = z.object({ reason: z.string().min(1) });

/** A tool's answer — the same shape as the MCP tool result it becomes. */
export const HostToolResultSchema = z.object({
  content: z.array(
    z.discriminatedUnion("type", [
      z.object({ type: z.literal("text"), text: z.string() }),
      z.object({
        type: z.literal("image"),
        data: z.string(),
        mimeType: z.string(),
      }),
    ]),
  ),
});
export type HostToolResult = z.infer<typeof HostToolResultSchema>;

/**
 * `POST /capture-pair` — two pages captured in the conversation's session at
 * one viewport and colour scheme, for a before / after pair
 * (`conversations/before-after`). Not an MCP tool of its own (it is not in
 * `shared/tools.ts`): the backend resolves both URLs (main and this
 * conversation's build) and the host opens each in a THROWAWAY page of the
 * session's context — the agent's tabs, and which one is current, untouched —
 * waits until it is ready (`waitForScreenReady`), captures it and closes it.
 *
 * An ADDED route, so no `HOST_PROTOCOL` bump: a host that predates it answers
 * 404, which the backend reads as "this host cannot capture yet" — bumping
 * would instead lock every checkout on the old protocol out of every browser
 * tool until main replaced the host.
 */
export const HostCapturePairBodySchema = z.object({
  conversationId: z.string().min(1),
  target: HostTargetSchema,
  /** Absolute http(s) URLs: the backend resolved both. */
  urls: z.tuple([z.string().url(), z.string().url()]),
  viewport: z.object({
    width: z.number().int().min(200).max(4000),
    height: z.number().int().min(200).max(4000),
  }),
  colorScheme: z.enum(["light", "dark"]),
});
export type HostCapturePairBody = z.infer<typeof HostCapturePairBodySchema>;

/** One captured page: its PNG and what its readiness wait saw. */
export const HostCaptureShotSchema = z.object({
  /** Base64 PNG of the viewport. */
  png: z.string(),
  /** Where the page ended (after redirects). */
  url: z.string(),
  /** The document's HTTP status (`null`: none reported). */
  httpStatus: z.number().int().nullable(),
  paintedAfterMs: z.number(),
  /** Loaders still visible at the readiness deadline (captured anyway). */
  stillBusy: z.array(z.string()),
  /**
   * The page was forced to a scheme and drew the other — why, in words
   * (page-ready's `schemeMismatch`). Only ever on the before: an after that
   * drew the other scheme fails the capture. Absent: it drew the scheme
   * asked, none was forced, or a host predating the check took it.
   */
  wrongScheme: z.string().optional(),
});
export type HostCaptureShot = z.infer<typeof HostCaptureShotSchema>;

export const HostCapturePairResultSchema = z.object({
  shots: z.tuple([HostCaptureShotSchema, HostCaptureShotSchema]),
  /** How long the capture queued for a browser slot (the host-wide e2e pool). */
  slotWaitedMs: z.number(),
});
export type HostCapturePairResult = z.infer<typeof HostCapturePairResultSchema>;

/**
 * `POST /capture-runs/start` — the same capture as `/capture-pair`, started as
 * a HOST RUN (`bin/host-runs.ts`): answered at once with its id, the capture
 * going on in the host, which outlives the backend. The backend then waits on
 * it (`/capture-runs/wait`) and can stop waiting — a main switch — while the
 * next backend joins the same run by id, so a capture of minutes (two pages
 * waiting out their loaders) never holds a backend's drain
 * (report-1795631244-jxa565). `caller` is handed back with the outcome and
 * never read by the host: what the backend needs to finish the call.
 *
 * ADDED routes, no `HOST_PROTOCOL` bump: a host that predates them answers
 * 404, read as `HostCannotCaptureError`. `/capture-pair` stays for backends
 * that predate the runs.
 */
export const HostCaptureRunStartBodySchema = HostCapturePairBodySchema.extend({
  caller: z.unknown(),
});
export type HostCaptureRunStartBody = z.infer<
  typeof HostCaptureRunStartBodySchema
>;

export const HostRunStartedSchema = z.object({ runId: z.string() });

/** `/capture-runs/*` and `/call-runs/*` peek and wait: one run of one conversation. */
export const HostRunRefSchema = z.object({
  runId: z.string().min(1),
  conversationId: z.string().min(1),
});
export type HostRunRef = z.infer<typeof HostRunRefSchema>;

/** Where a run stands. `unknown`: no such run of this conversation (or the host restarted). */
export const HostRunPeekSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("unknown") }),
  z.object({
    kind: z.literal("known"),
    startedAt: z.number(),
    phase: z.string(),
    ended: z.boolean(),
  }),
]);
export type HostRunPeek = z.infer<typeof HostRunPeekSchema>;

/**
 * `/capture-runs/wait` — answered once the run ended. The backend stops
 * waiting by aborting the request; the run goes on.
 */
export const HostCaptureRunWaitSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("unknown") }),
  z.object({
    kind: z.literal("done"),
    result: HostCapturePairResultSchema,
    caller: z.unknown(),
  }),
  /** The capture's own failure (a page that never painted, a navigation timed out). */
  z.object({
    kind: z.literal("failed"),
    error: z.string(),
    caller: z.unknown(),
  }),
]);
export type HostCaptureRunWait = z.infer<typeof HostCaptureRunWaitSchema>;

/**
 * `POST /call-runs/start` — browser tool calls started as a HOST RUN
 * (`bin/host-runs.ts`) and answered with its id at once; the backend then
 * waits on it (`/call-runs/wait`, peek `/call-runs/peek`). Every `browser_*`
 * MCP tool is a run tool (`Mcp.runTool`): a call runs an agent's script
 * (`browser_javascript` sleeping 20 s), a navigation, a wait for a browser
 * slot — p99 30–60 s — and a backend waiting inside its request held main's
 * old slot through a switch's drain (report-1795631244-jxa565, 2026-12-17:
 * 16 s). With a run, a switch answers the call at once and the next backend
 * joins the run by id.
 *
 * `calls` run in order, each to its own outcome — a failed one does not stop
 * the next: a recorded call is followed by the settle script and the
 * screenshot its recording frames (`server/internal/record-call.ts`), which
 * film what a failure left too. `caller` is handed back with the outcome.
 *
 * ADDED routes, no `HOST_PROTOCOL` bump: a host that predates them answers
 * 404, and the backend runs the call through `/call` inside its request, as
 * before, until main replaces the host.
 */
export const HostCallSchema = z.object({
  tool: z.string(),
  args: z.unknown(),
});
export type HostCall = z.infer<typeof HostCallSchema>;

export const HostCallRunStartBodySchema = z.object({
  conversationId: z.string().min(1),
  target: HostTargetSchema,
  calls: z.array(HostCallSchema).min(1).max(3),
  caller: z.unknown(),
});
export type HostCallRunStartBody = z.infer<typeof HostCallRunStartBodySchema>;

/** One call's outcome in a call run: its result, or its own failure's message. */
export const HostCallStepSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    result: HostToolResultSchema,
    durationMs: z.number(),
  }),
  z.object({ ok: z.literal(false), error: z.string(), durationMs: z.number() }),
]);
export type HostCallStep = z.infer<typeof HostCallStepSchema>;

/** `/call-runs/wait` — answered once every call of the run ended. */
export const HostCallRunWaitSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("unknown") }),
  z.object({
    kind: z.literal("done"),
    steps: z.array(HostCallStepSchema),
    caller: z.unknown(),
  }),
]);
export type HostCallRunWait = z.infer<typeof HostCallRunWaitSchema>;

/** A tool that threw: its message is the agent's to read. */
export const HostErrorBodySchema = z.object({ error: z.string() });

export const HostCloseResultSchema = z.object({ closed: z.boolean() });

/**
 * The request-origin source one conversation's session stamps on every
 * request, so its durable writes are recorded under it and reverted alone when
 * it closes — never another conversation's, never an e2e run's.
 */
export function browserSessionSource(conversationId: string): string {
  return `mcp-browser:${conversationId}`;
}
