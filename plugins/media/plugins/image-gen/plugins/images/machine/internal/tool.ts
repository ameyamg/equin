import { basename } from "node:path";
import { z } from "zod";
import { Mcp, type McpToolResult } from "@plugins/infra/plugins/mcp/server";
import { getConfig } from "@plugins/config_v2/server";
import { randomUUID } from "node:crypto";
import { getAttachment } from "@plugins/infra/plugins/attachments/server";
import { importAttachmentFile } from "@plugins/infra/plugins/attachments/machine";
import { stat } from "@plugins/packages/plugins/timed-fs/core";
import { resizeImageBytes } from "@plugins/infra/plugins/host-fs/plugins/image/machine";
import {
  QUALITIES,
  SIZE_PRESETS,
  modelQualities,
  type ImageModel,
} from "@plugins/media/plugins/image-gen/plugins/providers/core";
import { imageProviders } from "@plugins/media/plugins/image-gen/plugins/providers/server";
import {
  MAX_IMAGE_REFERENCES,
  ImagePromptSchema,
  describeRequestError,
  imageGenConfig,
  imgIdKind,
  resolvePreferredModel,
  spendMonthOf,
  type ImageReference,
} from "../../core";
import {
  REQUEST_DEADLINE_MS,
  awaitRequestSettled,
  createImageRequest,
  runImageRequest,
  monthSpendUsd,
  settledOutcome,
} from "../../server";
import { db } from "@plugins/database/server";

/** How long past a request's expiry the tool waits for it to settle (the expiry job's pickup). */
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
    .enum(SIZE_PRESETS)
    .optional()
    .describe("square (default), landscape or portrait."),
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

/** One model as the description lists it, with its price per image. */
function modelLine(model: ImageModel, isDefault: boolean): string {
  const { pricing } = model;
  const price =
    pricing.kind === "flat"
      ? `$${pricing.usdPerImage.square.toFixed(3)}/image (square)`
      : modelQualities(model)
          .map(
            (q) => `${q} $${(pricing.usdPerImage[q]?.square ?? 0).toFixed(3)}`,
          )
          .join(", ") + " per square image";
  const caps = [
    model.maxReferences > 0
      ? `up to ${model.maxReferences} references`
      : "no references",
    model.transparency ? "transparency" : null,
    `≤${Math.min(model.maxCount, MAX_TOOL_COUNT)} per call`,
  ]
    .filter((c) => c !== null)
    .join(", ");
  return `- \`${model.id}\`${isDefault ? " (default)" : ""} — ${model.label}: ${model.description} ${price}; ${caps}.`;
}

/** The catalog's models, the default marked, and the month's spend. */
async function liveDescription(): Promise<string> {
  const models = imageProviders().flatMap((p) => [...p.models]);
  const config = getConfig(imageGenConfig);
  const preferred = resolvePreferredModel(config.preferredModels, models);
  const spent = await monthSpendUsd(db, spendMonthOf(new Date()));
  const lines = models.map((m) =>
    modelLine(m, preferred.ok && preferred.model.id === m.id),
  );
  return [
    "Models:",
    ...(lines.length > 0 ? lines : ["- (none installed)"]),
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

/**
 * `generate_image`: makes the request (the tool's origin rule, this
 * conversation), runs it inline — the images take 5–60 s (a provider's long
 * run, handed off, is waited on until its collect settles it), the gallery shows
 * the pending rows meanwhile — and answers one image block per image (a
 * downscaled copy) and a JSON summary. Desktop-only: it reads the agent's
 * files and names the attachments' paths on disk.
 */
export const generateImageTool = Mcp.tool({
  name: GENERATE_IMAGE_TOOL,
  description: DESCRIPTION,
  inputSchema: inputShape,
  liveDescription,
  async handler(args, ctx): Promise<McpToolResult> {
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
    const ran = await runImageRequest(
      created.requestId,
      new AbortController().signal,
    );
    // A provider still making the images handed the request off: its collect
    // job settles it, and the tool waits for that settle — bounded past the
    // request's own expiry, which settles it before then.
    const outcome =
      ran.kind === "handed-off"
        ? await settledOutcome(
            await awaitRequestSettled(
              created.requestId,
              REQUEST_DEADLINE_MS + SETTLE_WAIT_GRACE_MS,
            ),
          )
        : ran;
    if (outcome.kind === "not-claimed") {
      throw new Error(
        `image request ${created.requestId} was settled before it could run`,
      );
    }
    if (outcome.kind === "failed") {
      throw new Error(
        `${describeRequestError(outcome.error, created.model.label)} (request ${created.requestId})`,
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
      text: JSON.stringify(
        {
          request: created.requestId,
          images: summary,
          ...(outcome.failures.length === 0
            ? {}
            : {
                // A partial batch: these images were not made (each its own reason).
                notMade: outcome.failures.map((f) => ({
                  id: f.id,
                  reason: describeRequestError(f.error, created.model.label),
                })),
              }),
          model: created.model.id,
          settings: created.settings,
          costUsd: outcome.request.costUsd,
          monthSpendUsd: await monthSpendUsd(db, spendMonthOf(new Date())),
        },
        null,
        2,
      ),
    });
    return { content };
  },
});
