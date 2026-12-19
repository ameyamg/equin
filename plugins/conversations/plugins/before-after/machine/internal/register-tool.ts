import { z } from "zod";
import {
  Mcp,
  type McpToolCallContext,
  type McpToolResult,
} from "@plugins/infra/plugins/mcp/server";
import {
  awaitCapturePair,
  peekCapturePair,
  startCapturePair,
  type CapturedPair,
} from "@plugins/infra/plugins/mcp/plugins/browser/server";
import { readImageSize } from "@plugins/packages/plugins/image-size/core";
import { readFile } from "@plugins/packages/plugins/timed-fs/core";
import {
  BEFORE_AFTER_COLOR_SCHEMES,
  CAPTURE_LABELS,
  DEFAULT_CAPTURE_VIEWPORT,
  parseRegisterInput,
  REGISTER_BEFORE_AFTER_TOOL,
  registerBeforeAfterInputShape,
  registeredPairText,
  type RegisterBeforeAfterInput,
} from "../../core";
import {
  registerBeforeAfterPair,
  type NewBeforeAfterPair,
} from "../../server/internal/pairs";

const DESCRIPTION = `Publish a before / after pair of screenshots: the user sees it as a swipe comparison under this call, in the conversation's Artifacts, and wherever you cite its id.

When: after you change something VISIBLE in the app, before you report back. One call per screen or state that changed (a list, its empty state, a dialog open) — not one for the whole change. Then cite the returned \`ba-…\` id in your final message (bare, as written), next to what it shows.

Two forms — pass exactly one:
- capture (default): \`route\` (+ \`title\`, optional \`width\` / \`height\` / \`colorScheme\`). Captures that route on MAIN (before) and on THIS conversation's build (after), at the same viewport (default ${DEFAULT_CAPTURE_VIEWPORT.width}×${DEFAULT_CAPTURE_VIEWPORT.height}), each once the page is ready (painted, network idle, no loader). Needs a build: run \`./equin build\` first. Main is read-only, so this shows a route as it loads — not a state that needs clicks. \`colorScheme\` (light / dark) shows both pages in that scheme without changing any setting — call once per scheme to check both; this build's page still drawing the other scheme (an app whose theme has no palette for it, e.g. dark-only Mail) is refused, naming the app (main's is only noted, so adding the missing palette can be shown); omitted, the pages wear the user's own scheme.
- files: \`beforePath\` + \`afterPath\` (+ \`title\`, optional \`beforeLabel\` / \`afterLabel\`): two PNGs you already made — a state that needs interaction (\`screenshot.ts --click …\` writes \`<out>-before.png\` / \`<out>-after.png\`), or a comparison other than main vs this build.

Returns the pair's id and both images, so you see what you published.`;

/**
 * What a capture's start hands to its run and gets back with the outcome: the
 * call's own words, so whichever backend's call sees the run end (after a
 * switch, the resuming call) registers the pair as asked.
 */
const CaptureCallerSchema = z.object({
  title: z.string(),
  route: z.string(),
  width: z.number(),
  height: z.number(),
  colorScheme: z.enum(BEFORE_AFTER_COLOR_SCHEMES).nullable(),
});
type CaptureCaller = z.infer<typeof CaptureCallerSchema>;

/**
 * `register_before_after`: capture (main vs this build) or read (two PNGs) a
 * pair, store it under the agent's tool call, answer its id and both images.
 * Desktop-only: it drives the agent browser and reads the agent's files.
 *
 * A run tool (`Mcp.runTool`): a capture is a run in the agent-browser host —
 * two pages, each waiting until ready, up to a minute each when a loader never
 * clears — so the call only waits on it, and a main switch answers it at once
 * with the run id instead of holding the old backend's drain and losing the
 * pair (report-1795631244-jxa565, 2026-12-15). The pair is registered by the
 * call that sees the capture end, under ITS tool-use id. The files form needs
 * no run: it answers at once.
 */
export const registerBeforeAfterTool = Mcp.runTool({
  name: REGISTER_BEFORE_AFTER_TOOL,
  description: DESCRIPTION,
  inputSchema: registerBeforeAfterInputShape,
  async start(args, ctx) {
    const input = parseRegisterInput(args);
    if (input.form === "files") {
      const { pair, notes } = await filesPair(input);
      return { kind: "answer", answer: await registered(pair, notes, ctx) };
    }
    const caller: CaptureCaller = {
      title: input.title,
      route: input.route,
      width: input.width ?? DEFAULT_CAPTURE_VIEWPORT.width,
      height: input.height ?? DEFAULT_CAPTURE_VIEWPORT.height,
      // Omitted: the user's own scheme, which this pair cannot name — null.
      colorScheme: input.colorScheme ?? null,
    };
    const runId = await startCapturePair(
      ctx.conversationId,
      {
        route: caller.route,
        width: caller.width,
        height: caller.height,
        ...(caller.colorScheme === null
          ? {}
          : { colorScheme: caller.colorScheme }),
      },
      caller,
    );
    return { kind: "run", runId };
  },
  async resume(runId, ctx) {
    const run = await peekCapturePair(runId, ctx.conversationId);
    if (run.kind === "unknown") throw new CaptureGoneError(runId);
    return { kind: "run", runId };
  },
  async wait(runId, until, ctx) {
    const outcome = await awaitCapturePair(runId, ctx.conversationId, until);
    // Stopped waiting (a switch, or the call's bound): answer at once, asking
    // the host nothing more — a retiring backend must not wait on it again.
    if (outcome === null)
      return {
        kind: "running",
        text: `The before / after capture ${runId} goes on in the agent browser.`,
      };
    switch (outcome.kind) {
      case "unknown":
        throw new CaptureGoneError(runId);
      case "failed":
        throw new Error(outcome.error);
      case "done": {
        const { pair, notes } = capturedPair(
          CaptureCallerSchema.parse(outcome.caller),
          outcome.pair,
        );
        return { kind: "done", answer: await registered(pair, notes, ctx) };
      }
    }
  },
});

/**
 * A capture run the host does not know: never this conversation's, or dropped
 * with the host (a restart, an upgrade by main). Thrown — an error answer — so
 * the call reads as registering nothing, never as a pair without its row.
 */
class CaptureGoneError extends Error {
  constructor(runId: string) {
    super(
      `No before / after capture ${runId} of this conversation: the agent browser host drops its captures when it restarts (main replaces it when a push changes its code). Call register_before_after again without runId.`,
    );
  }
}

type PairBody = Omit<NewBeforeAfterPair, "conversationId" | "toolUseId">;

/** Store the pair under the answering call and answer its id and both images. */
async function registered(
  pair: PairBody,
  notes: string[],
  ctx: McpToolCallContext,
): Promise<McpToolResult["content"]> {
  const id = await registerBeforeAfterPair({
    ...pair,
    conversationId: ctx.conversationId,
    toolUseId: ctx.toolUseId,
  });
  return [
    {
      type: "text",
      text: registeredPairText({
        id,
        title: pair.title,
        route: pair.route,
        width: pair.width,
        height: pair.height,
        colorScheme: pair.colorScheme,
        beforeLabel: pair.before.label,
        afterLabel: pair.after.label,
        notes,
      }),
    },
    { type: "image", data: base64(pair.before.png), mimeType: "image/png" },
    { type: "image", data: base64(pair.after.png), mimeType: "image/png" },
  ];
}

function capturedPair(
  caller: CaptureCaller,
  shot: CapturedPair,
): { pair: PairBody; notes: string[] } {
  const notes: string[] = [];
  for (const [side, page] of [
    [CAPTURE_LABELS.before, shot.before],
    [CAPTURE_LABELS.after, shot.after],
  ] as const) {
    if (page.httpStatus !== null && page.httpStatus >= 400) {
      notes.push(
        `Note: ${side} answered HTTP ${page.httpStatus} (${page.url}).`,
      );
    }
    if (page.stillBusy.length > 0) {
      notes.push(
        `Note: ${side} still showed a loader when captured: ${page.stillBusy.join(" | ")}.`,
      );
    }
    if (page.wrongScheme !== null) {
      notes.push(`Note: ${side} ${page.wrongScheme}`);
    }
  }
  return {
    pair: {
      title: caller.title,
      route: caller.route,
      width: caller.width,
      height: caller.height,
      colorScheme: caller.colorScheme,
      before: { png: shot.before.png, label: CAPTURE_LABELS.before },
      after: { png: shot.after.png, label: CAPTURE_LABELS.after },
    },
    notes,
  };
}

async function filesPair(
  input: Extract<RegisterBeforeAfterInput, { form: "files" }>,
): Promise<{ pair: PairBody; notes: string[] }> {
  const [before, after] = await Promise.all([
    readPng(input.beforePath),
    readPng(input.afterPath),
  ]);
  const notes =
    before.width === after.width && before.height === after.height
      ? []
      : [
          `Note: the two images differ in size (before ${before.width}×${before.height}, after ${after.width}×${after.height}) — a swipe compares them at the before's size.`,
        ];
  return {
    pair: {
      title: input.title,
      route: null,
      width: before.width,
      height: before.height,
      colorScheme: null,
      before: { png: before.bytes, label: input.beforeLabel ?? "before" },
      after: { png: after.bytes, label: input.afterLabel ?? "after" },
    },
    notes,
  };
}

/** One PNG file's bytes and pixel size; anything else is refused. */
async function readPng(
  path: string,
): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  const bytes = new Uint8Array(await readFile(path));
  if (!isPng(bytes)) throw new Error(`${path} is not a PNG file.`);
  const read = readImageSize(bytes);
  if (read.kind !== "size") {
    throw new Error(`${path}: cannot read the PNG's size (${read.kind}).`);
  }
  return { bytes, ...read.size };
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function isPng(bytes: Uint8Array): boolean {
  return PNG_SIGNATURE.every((b, i) => bytes[i] === b);
}

function base64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}
