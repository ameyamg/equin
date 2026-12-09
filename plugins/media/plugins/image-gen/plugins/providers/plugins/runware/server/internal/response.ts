import { z } from "zod";
import { readImageSize } from "@plugins/packages/plugins/image-size/core";
import type {
  ProviderError,
  ProviderHandoff,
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

/**
 * A finished image row (`includeCost: true`). The sync answer carries its
 * bytes (`outputType: "base64Data"`); a `getResponse` row (`status:
 * "success"`) may carry them or only their URL — Runware's docs show only the
 * URL, and whether a base64 task's poll answers base64 is not documented.
 */
const ImageRowSchema = z
  .object({
    taskType: z.literal("imageInference"),
    taskUUID: z.string(),
    status: z.literal("success").optional(),
    imageUUID: z.string(),
    imageBase64Data: z.string().min(1).optional(),
    imageURL: z.string().url().optional(),
    seed: z.number().optional(),
    cost: z.number().optional(),
  })
  .refine(
    (r) => r.imageBase64Data !== undefined || r.imageURL !== undefined,
    "an image row carries imageBase64Data or imageURL",
  );
export type RunwareImageRow = z.infer<typeof ImageRowSchema>;

/**
 * A row for a task still running: in a sync answer, one whose 120 s window
 * closed (Runware keeps running — and billing — it as an async task); in a
 * `getResponse` answer, one not finished yet.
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
): Extract<ProviderResult, { ok: false }> => ({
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

/**
 * The ticket of a handed-off task: its UUID, how many times it was asked
 * about, and when it was handed off (epoch ms).
 */
export interface RunwareTicket {
  taskUUID: string;
  checks: number;
  sinceMs: number;
}

/** Reads a stored ticket back; a malformed one is a bug. */
export function runwareTicket(ticket: unknown): RunwareTicket {
  return z
    .object({
      taskUUID: z.string().min(1),
      checks: z.number().int().nonnegative(),
      sinceMs: z.number(),
    })
    .parse(ticket);
}

/**
 * The wait before check `checks` (0-based) of a handed-off task: 1 s, then
 * ×1.5, at most 10 s — the cadence Runware's own SDK polls `getResponse` at
 * (`runware-typescript`'s client, read 2026-12-09). Runware has no change
 * signal a desktop can receive (webhooks only), so a timed re-check is the
 * one way to learn a task finished.
 */
export function checkAfterMs(checks: number): number {
  return Math.min(10_000, Math.round(1000 * 1.5 ** checks));
}

/** Hands `taskUUID` off: the request runs on at Runware, to be collected. */
export function handoff(ticket: RunwareTicket): ProviderHandoff {
  return {
    ok: "handoff",
    ticket: { ...ticket },
    checkAfterMs: checkAfterMs(ticket.checks),
  };
}

/** What one Runware answer says about one task, before its images are read. */
export type TaskAnswer =
  /**
   * The request failed as a whole, no image row; `code` is Runware's error
   * code when it gave one.
   */
  | {
      kind: "failed";
      result: Extract<ProviderResult, { ok: false }>;
      code: string | null;
    }
  /** The task is still running. */
  | { kind: "processing" }
  /** Image rows of the task (at least one), and Runware's error, if any. */
  | { kind: "rows"; rows: RunwareImageRow[]; error: RunwareError | null };

/**
 * Reads Runware's answer about task `taskUUID`.
 *
 * - `accepted`: whether Runware already accepted the task (a `getResponse`
 *   about it). Then no failure is "refused before it ran": its cost is
 *   unknown (`null`) whatever the HTTP status, since the task ran.
 * - Any row of the task still `processing` makes the whole answer
 *   `processing`: `getResponse` answers the task's complete set once done.
 */
export function readTaskAnswer(
  status: number,
  raw: string,
  taskUUID: string,
  accepted: boolean,
): TaskAnswer {
  const cost = (refusedBeforeRun: boolean) =>
    !accepted && refusedBeforeRun ? 0 : null;
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    return {
      kind: "failed",
      result: failed(
        {
          kind: "provider-failed",
          message: `Runware answered HTTP ${status}, not JSON: ${raw.slice(0, 300)}`,
          retryable: transientStatus(status),
        },
        cost(neverRan(status, null)),
      ),
      code: null,
    };
  }
  const parsed = BodySchema.safeParse(json);
  if (!parsed.success) {
    return {
      kind: "failed",
      result: failed(
        {
          kind: "provider-failed",
          message: `Runware answered an unknown shape (HTTP ${status}): ${raw.slice(0, 300)}`,
          retryable: false,
        },
        null,
      ),
      code: null,
    };
  }
  const { data = [], errors = [] } = parsed.data;
  const error =
    errors.find((e) => e.taskUUID === taskUUID) ?? errors[0] ?? null;
  const rows: RunwareImageRow[] = [];
  let processing = false;
  for (const row of data) {
    const pending = ProcessingRowSchema.safeParse(row);
    if (pending.success) {
      if (pending.data.taskUUID === taskUUID) processing = true;
      continue;
    }
    const image = ImageRowSchema.safeParse(row);
    if (!image.success) {
      return {
        kind: "failed",
        result: failed(
          {
            kind: "provider-failed",
            message: `Runware answered a data row of an unknown shape: ${JSON.stringify(row).slice(0, 300)}`,
            retryable: false,
          },
          null,
        ),
        code: null,
      };
    }
    if (image.data.taskUUID === taskUUID) rows.push(image.data);
  }
  if (processing) return { kind: "processing" };
  if (rows.length > 0) return { kind: "rows", rows, error };
  if (error) {
    return {
      kind: "failed",
      result: failed(
        mapRunwareError(status, error),
        cost(neverRan(status, error.code)),
      ),
      code: error.code,
    };
  }
  return {
    kind: "failed",
    result: failed(
      {
        kind: "provider-failed",
        message: `Runware answered HTTP ${status} with no image and no error: ${raw.slice(0, 300)}`,
        retryable: transientStatus(status),
      },
      cost(neverRan(status, null)),
    ),
    code: null,
  };
}

/** One image row with its bytes in hand. */
export interface FetchedRow {
  row: RunwareImageRow;
  bytes: Uint8Array;
}

/**
 * A batch of exactly `count` slots from a task's image rows: each row made
 * (its size and format read from its bytes — Runware's rows carry no size —
 * or failed when the bytes are no image), then one failed slot per image not
 * answered: Runware's error when it gave one (its errors are per task, not
 * per image), else "no result". A partial batch keeps the images that were
 * made. The cost is Runware's own: the sum of the rows' `cost` (null if any
 * lacks one); the docs call each row's `cost` "Task cost in USD" and deliver
 * each result of a task as its own message with its own cost, so a row's
 * cost is read as its image's — not yet confirmed on a live batch of more
 * than one.
 */
export function batchOf(
  fetched: readonly FetchedRow[],
  error: RunwareError | null,
  status: number,
  count: number,
): ProviderResult {
  const made: ProviderSlot[] = [];
  const costs: number[] = [];
  for (const { row, bytes } of fetched) {
    if (row.cost !== undefined) costs.push(row.cost);
    const mime = sniffMime(bytes);
    const read = readImageSize(bytes);
    if (mime === null || read.kind !== "size") {
      made.push({
        ok: false,
        error: {
          kind: "provider-failed",
          message: `Runware image ${row.imageUUID} is not a readable PNG, WEBP or JPEG (${bytes.length} bytes)`,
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
        seed: row.seed ?? null,
        providerState: null,
      },
    });
  }
  const rowCount = made.length;
  const costUsd =
    costs.length === rowCount ? costs.reduce((a, b) => a + b, 0) : null;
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
    : {
        kind: "provider-failed",
        message: `Runware answered ${rowCount} of the ${count} images asked for, with no error for the rest`,
        retryable: true,
      };
  return {
    ok: true,
    slots: [
      ...made,
      ...Array.from({ length: count - rowCount }, (): ProviderSlot => ({
        ok: false,
        error: missing,
      })),
    ],
    costUsd,
  };
}

/**
 * Reads Runware's sync answer to one imageInference task of `count` images.
 *
 * - The task still running when Runware's 120 s sync window closed: handed
 *   off — Runware runs it on as an async task, collected by `getResponse`
 *   (`collectFromRunware`). Any image rows of it already answered are
 *   dropped: `getResponse` answers the task's complete set.
 * - No image row (Runware's error, a non-2xx, or a body that is not
 *   Runware's): the request failed as a whole — billed `0` when Runware
 *   refused it before running it, else unknown (`null`).
 * - Otherwise a batch of exactly `count` slots ({@link batchOf}), the bytes
 *   read from each row's base64 (asked for: `outputType: "base64Data"`).
 */
export function parseInferenceResponse(
  status: number,
  raw: string,
  taskUUID: string,
  count: number,
  nowMs: number,
): ProviderResult | ProviderHandoff {
  const answer = readTaskAnswer(status, raw, taskUUID, false);
  if (answer.kind === "processing") {
    return handoff({ taskUUID, checks: 0, sinceMs: nowMs });
  }
  if (answer.kind === "failed") return answer.result;
  const fetched: FetchedRow[] = [];
  for (const row of answer.rows) {
    if (row.imageBase64Data === undefined) {
      return failed(
        {
          kind: "provider-failed",
          message: `Runware answered image ${row.imageUUID} as a URL, not the base64 asked for`,
          retryable: false,
        },
        null,
      );
    }
    fetched.push({
      row,
      bytes: new Uint8Array(Buffer.from(row.imageBase64Data, "base64")),
    });
  }
  return batchOf(fetched, answer.error, status, count);
}
