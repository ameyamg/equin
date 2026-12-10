import { basename } from "node:path";
import { z } from "zod";
import { Mcp, type McpToolResult } from "@plugins/infra/plugins/mcp/server";
import { getConfig } from "@plugins/config_v2/server";
import { randomUUID } from "node:crypto";
import { getAttachment } from "@plugins/infra/plugins/attachments/server";
import { importAttachmentFile } from "@plugins/infra/plugins/attachments/machine";
import { wallNow } from "@plugins/packages/plugins/deadline/core";
import { stat } from "@plugins/packages/plugins/timed-fs/core";
import { resizeImageBytes } from "@plugins/infra/plugins/host-fs/plugins/image/machine";
import {
  ASPECT_RATIOS,
  QUALITIES,
} from "@plugins/media/plugins/image-gen/plugins/providers/core";
import { imageProviders } from "@plugins/media/plugins/image-gen/plugins/providers/server";
import {
  MAX_IMAGE_REFERENCES,
  ImagePromptSchema,
  describeRequestError,
  formatGenerateImageAnswer,
  imageGenConfig,
  igrIdKind,
  imgIdKind,
  resolvePreferredModel,
  spendMonthOf,
  type ImageReference,
} from "../../core";
import {
  REQUEST_DEADLINE_MS,
  RequestNotSettledError,
  awaitRequestSettled,
  createImageRequest,
  monthSpendUsd,
  readImageRequest,
  settledOutcome,
  type ImageRequestRow,
} from "../../server";
import { db } from "@plugins/database/server";
import { modelListLines } from "./model-list";

/** How long past a request's expiry a waiter allows for the expiry job's pickup. */
const SETTLE_WAIT_GRACE_MS = 2 * 60_000;

/** The tool's name — the one spelling. */
export const GENERATE_IMAGE_TOOL = "generate_image";

/** The largest file a reference may name — a photo or a render, not a stray archive. */
const MAX_REFERENCE_FILE_BYTES = 20 * 1024 * 1024;

/** The most images one tool call makes: its answer carries one image block each. */
const MAX_TOOL_COUNT = 4;

/**
 * The long edge of the copy the agent sees (a model's vision input is about
 * this size): the full image stays in its attachment, `file` names it.
 */
const PREVIEW_EDGE = 1280;

const DESCRIPTION = `Generate images from a text prompt (and optional reference images). You SEE the images: each comes back as an image block (a smaller copy), then a JSON summary.

The images are saved as records in the user's Image Studio gallery (linked to this conversation) and as this conversation's attachments. The summary gives, per image:
- \`id\` (\`img-…\`) — pass it in \`references\` to edit or continue from it ("same, but at night"): pass the previous image's id to iterate on it.
- \`attachment\` (\`/api/attachments/<uuid>\`) — embed it in a page or message as \`![](/api/attachments/<uuid>)\`.
- \`file\` — the full-size file on disk: \`cp\` it into a repo when you need the image as an asset.

The images take 5–60 s. If equin's backend switches to new code meanwhile (or after several minutes), the call answers with the request id (\`igr-…\`) at once: call again with \`runId\` set to it to get the images — the generation goes on, and is never started or paid for twice.

Every call costs real money (see the models' prices below) and counts against the user's monthly image budget; past it the tool refuses. Generate only what you need: start with count 1.

\`references\`: \`img-…\` ids, attachment uuids, or absolute paths of image files you can read (PNG, JPEG, WebP, GIF).`;

const inputShape = {
  prompt: ImagePromptSchema.describe("What to make, in words."),
  references: z
    .array(z.string().min(1))
    .max(MAX_IMAGE_REFERENCES)
    .optional()
    .describe(
      "Reference images: img-… ids, attachment uuids, or absolute file paths.",
    ),
  model: z
    .string()
    .optional()
    .describe(
      "A model id from the list below (<provider>/<model>); omitted: the user's default.",
    ),
  size: z
    .enum(ASPECT_RATIOS)
    .optional()
    .describe(
      "Aspect ratio, width:height — 1:1 (default), 16:9 / 9:16, 3:2 / 2:3, 4:3 / 3:4, 5:4 / 4:5, 21:9.",
    ),
  quality: z
    .enum(QUALITIES)
    .optional()
    .describe(
      "For a model with a quality setting (see below); omitted: its default.",
    ),
  count: z
    .number()
    .int()
    .min(1)
    .max(MAX_TOOL_COUNT)
    .optional()
    .describe(`How many images (1–${MAX_TOOL_COUNT}, default 1).`),
  transparent: z
    .boolean()
    .optional()
    .describe("A transparent background (models that support it)."),
};

/** The catalog's models by billing account, the default marked, and the month's spend. */
async function liveDescription(): Promise<string> {
  const providers = imageProviders();
  const models = providers.flatMap((p) => [...p.models]);
  const config = getConfig(imageGenConfig);
  const preferred = resolvePreferredModel(config.preferredModels, models);
  const spent = await monthSpendUsd(db, spendMonthOf(new Date()));
  return [
    ...modelListLines(
      providers,
      preferred.ok ? preferred.model.id : null,
      MAX_TOOL_COUNT,
    ),
    preferred.ok ? "" : `No default model: ${preferred.message}`,
    `Spent this month: $${spent.toFixed(2)} of a $${config.monthlyBudgetUsd.toFixed(2)} budget.`,
  ]
    .filter((l) => l !== "")
    .join("\n");
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** An image file's type, read from its first bytes. */
function sniffImageMime(bytes: Uint8Array): string | null {
  const at = (i: number) => bytes[i];
  if (at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47)
    return "image/png";
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return "image/jpeg";
  if (at(0) === 0x47 && at(1) === 0x49 && at(2) === 0x46) return "image/gif";
  const ascii = (from: number, to: number) =>
    String.fromCharCode(...bytes.subarray(from, to));
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return null;
}

/**
 * A reference as the agent spelled it, as a request records it: an `img-…`
 * id, an attachment uuid, or a file (stored as an attachment first).
 */
async function toReference(spelled: string): Promise<ImageReference> {
  if (imgIdKind.is(spelled))
    return { kind: "image", id: imgIdKind.parse(spelled) };
  if (UUID.test(spelled)) {
    const id = spelled.toLowerCase();
    if ((await getAttachment(id)) === null) {
      throw new Error(`references: no attachment ${spelled}`);
    }
    return { kind: "attachment", id };
  }
  if (spelled.startsWith("/")) {
    // Read as this machine's user, like the agent's own reads: only a regular
    // file, bounded, and only an image (sniffed from its first bytes before
    // anything is copied).
    const info = await stat(spelled);
    if (!info.isFile()) {
      throw new Error(`references: ${spelled} is not a regular file`);
    }
    if (info.size > MAX_REFERENCE_FILE_BYTES) {
      throw new Error(
        `references: ${spelled} is ${info.size} bytes; a reference image may be at most ${MAX_REFERENCE_FILE_BYTES}`,
      );
    }
    const head = new Uint8Array(
      await Bun.file(spelled).slice(0, 16).arrayBuffer(),
    );
    const mime = sniffImageMime(head);
    if (mime === null) {
      throw new Error(
        `references: ${spelled} is not a PNG, JPEG, WebP or GIF image`,
      );
    }
    const { attachment } = await importAttachmentFile({
      id: randomUUID(),
      filename: basename(spelled),
      mime,
      path: spelled,
    });
    return { kind: "attachment", id: attachment.id };
  }
  throw new Error(
    `references: "${spelled}" is neither an img-… id, an attachment uuid nor an absolute file path`,
  );
}

function base64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

/** The model's label for words about a request, its id when the catalog lost it. */
function modelLabel(modelId: string): string {
  for (const p of imageProviders())
    for (const m of p.models) if (m.id === modelId) return m.label;
  return modelId;
}

/** A settled request as the tool answers it: one image block each, then the summary. */
async function answerOf(
  request: ImageRequestRow,
): Promise<McpToolResult["content"]> {
  const outcome = await settledOutcome(request);
  const label = modelLabel(request.model);
  if (outcome.kind === "failed") {
    throw new Error(
      `${describeRequestError(outcome.error, label)} (request ${request.id})`,
    );
  }
  const content: McpToolResult["content"] = [];
  const summary = [];
  for (const image of outcome.images) {
    const preview = await resizeImageBytes(image.bytes, PREVIEW_EDGE);
    content.push({
      type: "image",
      data: base64(new Uint8Array(preview.data)),
      mimeType: preview.type,
    });
    const att = await getAttachment(image.attachmentId);
    if (!att) throw new Error(`attachment ${image.attachmentId} vanished`);
    summary.push({
      id: image.id,
      attachment: `/api/attachments/${image.attachmentId}`,
      file: att.diskPath,
      width: image.width,
      height: image.height,
      ...(image.revisedPrompt === null
        ? {}
        : { revisedPrompt: image.revisedPrompt }),
    });
  }
  content.push({
    type: "text",
    text: formatGenerateImageAnswer({
      request: request.id,
      images: summary,
      ...(outcome.failures.length === 0
        ? {}
        : {
            // A partial batch: these images were not made (each its own reason).
            notMade: outcome.failures.map((f) => ({
              id: f.id,
              reason: describeRequestError(f.error, label),
            })),
          }),
      model: request.model,
      settings: request.settings,
      costUsd: outcome.request.costUsd,
      monthSpendUsd: await monthSpendUsd(db, spendMonthOf(new Date())),
    }),
  });
  return content;
}

/**
 * `generate_image`: makes the request (the tool's origin rule, this
 * conversation) and waits on its run — `image-gen.run`, a detached child that
 * outlives this backend, so a main switch mid-generation neither holds the
 * old backend nor loses the paid images. The wait is `Mcp.runTool`'s: at most
 * 9 minutes, and answered at once with the request id when the backend is
 * swapped out; called again with that id it waits on, never asking the
 * provider twice (the request's claim is the guard). Settled, it answers one
 * image block per image (a downscaled copy) and a JSON summary.
 * Desktop-only: it reads the agent's files and names the attachments' paths
 * on disk.
 */
export const generateImageTool = Mcp.runTool({
  name: GENERATE_IMAGE_TOOL,
  description: DESCRIPTION,
  inputSchema: inputShape,
  liveDescription,
  async start(args, ctx) {
    const references: ImageReference[] = [];
    for (const r of args.references ?? [])
      references.push(await toReference(r));
    const created = await createImageRequest({
      prompt: args.prompt,
      model: args.model ?? null,
      settings: {
        size: args.size,
        quality: args.quality,
        count: args.count,
        transparent: args.transparent,
      },
      references,
      caller: { kind: "tool", conversationId: ctx.conversationId },
    });
    return { kind: "run", runId: created.requestId };
  },
  async resume(runId, ctx) {
    const request = igrIdKind.is(runId) ? await readImageRequest(runId) : null;
    if (request === null || request.conversationId !== ctx.conversationId)
      return {
        kind: "answer",
        text: `Refused: no image request ${runId} of this conversation.`,
      };
    return { kind: "run", runId: request.id };
  },
  async wait(runId, until) {
    const request = await awaitRequestSettled(runId, until);
    if (request.state === "done" || request.state === "failed")
      return { kind: "done", answer: await answerOf(request) };
    // The request's expiry (a wall-clock runAt) settles it by then: past it,
    // the queue is down.
    if (
      wallNow("expiry") >
      request.createdAt.getTime() + REQUEST_DEADLINE_MS + SETTLE_WAIT_GRACE_MS
    )
      throw new RequestNotSettledError(request.id, request.state);
    const where =
      request.state === "queued"
        ? "queued, its run not started yet"
        : request.ticket !== null
          ? "running: its provider is still making the images and is asked again shortly"
          : "running: its provider is making the images";
    return {
      kind: "running",
      text: `Image request ${request.id} (${modelLabel(request.model)}) is ${where}. Its images show in the Image Studio gallery as they arrive.`,
    };
  },
});
