import { z } from "zod";
import { readImageSize } from "@plugins/packages/plugins/image-size/core";
import type {
  ProviderError,
  ProviderResult,
  ProviderSlot,
} from "@plugins/media/plugins/image-gen/plugins/providers/server";

/**
 * One `errors[]` entry (https://runware.ai/docs/models-api/errors): a code,
 * its message, and — on a task the API accepted — whether sending it again
 * can succeed. Rule fields beside them are ignored.
 */
const RunwareErrorSchema = z.object({
  code: z.string(),
  message: z.string(),
  taskUUID: z.string().optional(),
  retryable: z.boolean().optional(),
});
type RunwareError = z.infer<typeof RunwareErrorSchema>;

/** A finished image row (`outputType: "base64Data"`, `includeCost: true`). */
const ImageRowSchema = z.object({
  taskType: z.literal("imageInference"),
  taskUUID: z.string(),
  imageUUID: z.string(),
  imageBase64Data: z.string().min(1),
  seed: z.number().optional(),
  cost: z.number().optional(),
});

/**
 * A row for a task still running when the sync window (120 s over HTTP)
 * closed: Runware keeps running — and bills — it as an async task.
 */
const ProcessingRowSchema = z.object({
  taskUUID: z.string(),
  status: z.literal("processing"),
});

const BodySchema = z.object({
  data: z.array(z.unknown()).optional(),
  errors: z.array(RunwareErrorSchema).optional(),
});

/** Request errors: Runware refused the task before it ran (HTTP 400). */
const REQUEST_ERROR_CODES = new Set([
  "missingParameter",
  "unsupportedParameter",
  "invalidType",
  "invalidValue",
  "conflictParameters",
  "unreachableMedia",
  "invalidMedia",
]);

/**
 * A whole-request failure. `costUsd` is what is known of its cost: `0` when
 * Runware refused the task before running it (HTTP 400 request errors, 401,
 * 402, 403, 429 — "the request was not processed"), `null` when it may have
 * run (Runware bills every task that runs, and an error carries no cost).
 */
const failed = (
  error: ProviderError,
  costUsd: number | null,
): ProviderResult => ({
  ok: false,
  error,
  costUsd,
});

/** Whether a failed answer means the task never ran, so nothing was billed. */
function neverRan(status: number, code: string | null): boolean {
  if ([401, 402, 403, 429].includes(status)) return true;
  if (code === "invalidApiKey") return true;
  return code !== null && REQUEST_ERROR_CODES.has(code);
}

/** An HTTP status that says asking again later may help. */
const transientStatus = (status: number) => status === 429 || status >= 500;

/** One Runware error, as the contract's discriminated failure. */
export function mapRunwareError(
  status: number,
  error: RunwareError,
): ProviderError {
  const message = `${error.code}: ${error.message}`;
  if (status === 401 || error.code === "invalidApiKey") {
    return { kind: "key-refused" };
  }
  if (status === 403) {
    // A key Runware knows, without permission for this request: re-pasting
    // it fixes nothing, so it is not `key-refused` — Runware's words say why.
    return {
      kind: "provider-failed",
      message: `Runware denied this key permission for image generation (${message})`,
      retryable: false,
    };
  }
  if (status === 402) return { kind: "out-of-credit" };
  if (error.code === "rejectedContent") {
    return { kind: "content-rejected", message: error.message };
  }
  if (REQUEST_ERROR_CODES.has(error.code)) {
    return { kind: "invalid-request", message };
  }
  return {
    kind: "provider-failed",
    message,
    retryable: error.retryable ?? transientStatus(status),
  };
}

/** The image's format, from its leading bytes — what Runware sent, not what was asked. */
function sniffMime(bytes: Uint8Array): string | null {
  const ascii = (at: number, s: string) =>
    [...s].every((c, k) => bytes[at + k] === c.charCodeAt(0));
  if (bytes[0] === 0x89 && ascii(1, "PNG")) return "image/png";
  if (ascii(0, "RIFF") && ascii(8, "WEBP")) return "image/webp";
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
  return null;
}

/** A task Runware was still running when its sync window closed. */
function stillRunning(taskUUID: string): ProviderError {
  return {
    kind: "provider-failed",
    message: `Runware was still generating task ${taskUUID} when its 120 s answer window closed; it finishes and is billed on Runware's side, but its images are not fetched — asking again pays again`,
    // Not "retry": the first run is already paid for, and a second request
    // would bill again while it finishes unseen.
    retryable: false,
  };
}

/**
 * Reads Runware's answer to one imageInference task of `count` images.
 *
 * - No image row (Runware's error, a task still running past the 120 s
 *   window, a non-2xx, or a body that is not Runware's): the request failed
 *   as a whole — billed `0` when Runware refused it before running it, else
 *   unknown (`null`).
 * - Otherwise a batch of exactly `count` slots: each image row of this task
 *   made (its size and format read from its bytes — Runware's rows carry no
 *   size — or failed when the bytes are no image), then one failed slot per
 *   image not answered: Runware's error when it gave one (its errors are per
 *   task, not per image), else "still running past the 120 s window" or "no
 *   result". A partial batch keeps the images that were made.
 * - The cost is Runware's own: the sum of the image rows' `cost` (null if
 *   any lacks one). An error carries no cost, so a failed result's spend,
 *   if Runware billed one, is not in it. The docs call each row's `cost`
 *   "Task cost in USD" and deliver each result of a task as its own message
 *   with its own cost, so a row's cost is read as its image's; not yet
 *   confirmed on a live batch of more than one.
 */
export function parseInferenceResponse(
  status: number,
  raw: string,
  taskUUID: string,
  count: number,
): ProviderResult {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    return failed(
      {
        kind: "provider-failed",
        message: `Runware answered HTTP ${status}, not JSON: ${raw.slice(0, 300)}`,
        retryable: transientStatus(status),
      },
      neverRan(status, null) ? 0 : null,
    );
  }
  const parsed = BodySchema.safeParse(json);
  if (!parsed.success) {
    return failed(
      {
        kind: "provider-failed",
        message: `Runware answered an unknown shape (HTTP ${status}): ${raw.slice(0, 300)}`,
        retryable: false,
      },
      null,
    );
  }
  const { data = [], errors = [] } = parsed.data;
  const error =
    errors.find((e) => e.taskUUID === taskUUID) ?? errors[0] ?? null;

  const made: ProviderSlot[] = [];
  const costs: number[] = [];
  let processing = false;
  for (const row of data) {
    const pending = ProcessingRowSchema.safeParse(row);
    if (pending.success) {
      if (pending.data.taskUUID === taskUUID) processing = true;
      continue;
    }
    const image = ImageRowSchema.safeParse(row);
    if (!image.success) {
      return failed(
        {
          kind: "provider-failed",
          message: `Runware answered a data row of an unknown shape: ${JSON.stringify(row).slice(0, 300)}`,
          retryable: false,
        },
        null,
      );
    }
    if (image.data.taskUUID !== taskUUID) continue;
    if (image.data.cost !== undefined) costs.push(image.data.cost);
    const bytes = new Uint8Array(
      Buffer.from(image.data.imageBase64Data, "base64"),
    );
    const mime = sniffMime(bytes);
    const read = readImageSize(bytes);
    if (mime === null || read.kind !== "size") {
      made.push({
        ok: false,
        error: {
          kind: "provider-failed",
          message: `Runware image ${image.data.imageUUID} is not a readable PNG, WEBP or JPEG (${bytes.length} bytes)`,
          retryable: true,
        },
      });
      continue;
    }
    made.push({
      ok: true,
      image: {
        bytes,
        mime,
        width: read.size.width,
        height: read.size.height,
        revisedPrompt: null,
        seed: image.data.seed ?? null,
        providerState: null,
      },
    });
  }
  const rowCount = made.length;
  const costUsd =
    costs.length === rowCount ? costs.reduce((a, b) => a + b, 0) : null;

  if (rowCount === 0) {
    if (error) {
      return failed(
        mapRunwareError(status, error),
        neverRan(status, error.code) ? 0 : null,
      );
    }
    return failed(
      processing
        ? stillRunning(taskUUID)
        : {
            kind: "provider-failed",
            message: `Runware answered HTTP ${status} with no image and no error: ${raw.slice(0, 300)}`,
            retryable: transientStatus(status),
          },
      neverRan(status, null) ? 0 : null,
    );
  }
  if (rowCount > count) {
    return failed(
      {
        kind: "provider-failed",
        message: `Runware answered ${rowCount} images for the ${count} asked for`,
        retryable: false,
      },
      costUsd,
    );
  }
  const missing: ProviderError = error
    ? mapRunwareError(status, error)
    : processing
      ? stillRunning(taskUUID)
      : {
          kind: "provider-failed",
          message: `Runware answered ${rowCount} of the ${count} images asked for, with no error for the rest`,
          retryable: true,
        };
  const slots: ProviderSlot[] = [
    ...made,
    ...Array.from({ length: count - rowCount }, (): ProviderSlot => ({
      ok: false,
      error: missing,
    })),
  ];
  return {
    ok: true,
    slots,
    costUsd: processing ? null : costUsd,
  };
}
