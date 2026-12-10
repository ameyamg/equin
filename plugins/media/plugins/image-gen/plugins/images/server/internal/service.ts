import { anySignal } from "@plugins/packages/plugins/floor-compat/core";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@plugins/database/server";
import {
  awakeTimeoutSignal,
  wallNow,
} from "@plugins/packages/plugins/deadline/core";
import { getConfig } from "@plugins/config_v2/server";
import {
  createAttachment,
  getAttachment,
  readAttachmentBytes,
} from "@plugins/infra/plugins/attachments/server";
import { defineJob, type EnqueueTx } from "@plugins/infra/plugins/jobs/server";
import {
  _conversations,
  conversationAttachments,
} from "@plugins/tasks/plugins/tasks-core/server";
import {
  assertRequestFits,
  defaultSettings,
  estimateCostUsd,
  ImageRequestMisfitError,
  InvalidImageModelIdError,
  parseImageModelId,
  type GenerationSettings,
  type ImageModel,
  type Quality,
  type AspectRatio,
} from "@plugins/media/plugins/image-gen/plugins/providers/core";
import {
  collectImages,
  generateImages,
  imageProviders,
  resolveImageModel,
  UnknownImageModelError,
  type GenerationHandoff,
  type GenerationResult,
  type ProviderState,
  type ReferenceImage,
} from "@plugins/media/plugins/image-gen/plugins/providers/server";
import {
  MAX_COMPARISON_VARIANTS,
  MAX_IMAGES_PER_REQUEST,
  describeRequestError,
  igrIdKind,
  spendMonthOf,
  type GenerateImageAnswer,
  imageGenConfig,
  resolvePreferredModel,
  type ImageComparisonId,
  type ImageId,
  type ImageOrigin,
  type ImageReference,
  type ImageRequestError,
  type ImageRequestId,
} from "../../core";
import {
  claimRequest,
  imagesByIds,
  monthSpendUsd,
  recordLateCost,
  requestById,
  requestImages,
  reserveAndInsert,
  settleBatch,
  settleFailed,
  storeTicket,
  type FailedImage,
  type ImageRow,
  type ReadyImage,
  type RecordedIds,
  type RequestRow,
  type VariantInsert,
} from "./store";
import {
  generatedImageAttachments,
  imageRequestAttachments,
} from "./schema-attachments";
import { ReferenceGoneError, runFailure, type RunStage } from "./run-failure";

/**
 * The provider call's outer bound: a generation takes 5–60 s, and a provider
 * bounds each of its own calls (Google and Runware: 180 s); past 200 s
 * nothing is coming. Runware hands off a task whose call this bound ends once
 * its POST started (it may be running and billed), so nothing paid is lost. A bound around a
 * third-party API, not a fix.
 */
export const RUN_TIMEOUT_MS = 200_000;

/**
 * The outer bound of one `collect` of a handed-off request (a provider
 * bounds its own: Runware 30 s). A collect cut short is asked again.
 */
export const COLLECT_TIMEOUT_MS = 60_000;

/** When a collect cut short (its bound, a stopping server) asks again. */
const RECHECK_AFTER_CUT_MS = 5_000;

/**
 * When an unsettled request is failed as `interrupted`: the run job's queue
 * wait (seconds-class slots) plus its provider bound, plus the slowest
 * handed-off generation (Runware documents FLUX 3 runs up to ~6 min), with
 * room. Only a run whose process died, or a provider task that never
 * finished, is still unsettled by then — its expiry job (enqueued with the
 * request, in its transaction) settles it, so a pending tile never stays
 * pending forever.
 */
export const REQUEST_DEADLINE_MS = 15 * 60_000;

/** No model can take the request as asked (unknown id, no default, a misfit, a bad reference). */
export class ImageRequestRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImageRequestRefusedError";
  }
}

/** The knobs a caller may set; the rest are the model's defaults (`defaultSettings`). */
export interface SettingsInput {
  size?: AspectRatio;
  /** `null`: the model's lack of a quality knob, said explicitly. */
  quality?: Quality | null;
  count?: number;
  transparent?: boolean;
}

/** One variant of a send: a model from outside (`<provider>/<key>`, or `null` for the default) and its settings. */
export interface ImageVariantInput {
  model: string | null;
  settings: SettingsInput;
}

/** Who asks for a send. */
export type ImageRequestCaller =
  /** The Studio: always `studio`, with the conversation it names, if any. */
  | { kind: "studio"; conversationId: string | null }
  /** A tool call: its conversation; the origin rule decides. */
  | { kind: "tool"; conversationId: string };

/** One send: a prompt over one or more variants (several are one comparison). */
export interface NewImageRequests {
  prompt: string;
  variants: readonly ImageVariantInput[];
  references: readonly ImageReference[];
  caller: ImageRequestCaller;
}

/** One request, a tool call's: a single variant. */
export interface NewImageRequest {
  prompt: string;
  /** A model id from outside (`<provider>/<key>`), or `null` for the default. */
  model: string | null;
  settings: SettingsInput;
  references: readonly ImageReference[];
  caller: ImageRequestCaller;
}

export interface CreatedImageRequest {
  requestId: ImageRequestId;
  imageIds: ImageId[];
  model: ImageModel;
  settings: GenerationSettings;
  origin: ImageOrigin;
  estimatedUsd: number;
}

export interface CreatedImageRequests {
  /** `null` for a send of one variant. */
  comparisonId: ImageComparisonId | null;
  /** One per variant, in the order sent. */
  requests: CreatedImageRequest[];
}

/** Every model of every installed provider. */
function catalogModels(): ImageModel[] {
  return imageProviders().flatMap((p) => [...p.models]);
}

/** The model a request names, or the configured default. */
export function requestModel(model: string | null): ImageModel {
  if (model === null) {
    const preferred = resolvePreferredModel(
      getConfig(imageGenConfig).preferredModels,
      catalogModels(),
    );
    if (!preferred.ok) throw new ImageRequestRefusedError(preferred.message);
    return preferred.model;
  }
  try {
    return resolveImageModel(parseImageModelId(model)).model;
  } catch (err) {
    if (
      err instanceof UnknownImageModelError ||
      err instanceof InvalidImageModelIdError
    ) {
      throw new ImageRequestRefusedError(
        `${err.message}. Installed models: ${
          catalogModels()
            .map((m) => m.id)
            .join(", ") || "none"
        }.`,
      );
    }
    throw err;
  }
}

/** `input` over the model's defaults. */
export function requestSettings(
  model: ImageModel,
  input: SettingsInput,
): GenerationSettings {
  const base = defaultSettings(model);
  return {
    size: input.size ?? base.size,
    quality: input.quality === undefined ? base.quality : input.quality,
    count: input.count ?? base.count,
    transparent: input.transparent ?? base.transparent,
  };
}

/** A variant resolved and checked: its model, settings and estimate. */
function resolveVariant(
  variant: ImageVariantInput,
  referenceCount: number,
): VariantInsert {
  const model = requestModel(variant.model);
  const settings = requestSettings(model, variant.settings);
  if (settings.count > MAX_IMAGES_PER_REQUEST) {
    throw new ImageRequestRefusedError(
      `at most ${MAX_IMAGES_PER_REQUEST} images per request (got ${settings.count})`,
    );
  }
  try {
    assertRequestFits(model, { settings, referenceCount });
  } catch (err) {
    if (err instanceof ImageRequestMisfitError) {
      throw new ImageRequestRefusedError(err.message);
    }
    throw err;
  }
  const estimate = estimateCostUsd(model, settings);
  if (!estimate.ok) {
    throw new Error(
      `unreachable: ${model.id} fits the request but has no estimate (${estimate.reasons.join("; ")})`,
    );
  }
  return { model, settings, estimatedUsd: estimate.usd };
}

/**
 * Every variant resolved, or the send refused: at least one, at most
 * {@link MAX_COMPARISON_VARIANTS}, and no two naming the same model and
 * quality (they would make the same thing twice).
 */
function resolveVariants(
  variants: readonly ImageVariantInput[],
  referenceCount: number,
): readonly [VariantInsert, ...VariantInsert[]] {
  if (variants.length > MAX_COMPARISON_VARIANTS) {
    throw new ImageRequestRefusedError(
      `at most ${MAX_COMPARISON_VARIANTS} variants per send (got ${variants.length})`,
    );
  }
  const resolved = variants.map((v) => resolveVariant(v, referenceCount));
  const seen = new Set<string>();
  for (const v of resolved) {
    const key = `${v.model.id} ${v.settings.quality ?? ""}`;
    if (seen.has(key)) {
      throw new ImageRequestRefusedError(
        `${v.model.label}${v.settings.quality === null ? "" : ` at ${v.settings.quality} quality`} is asked for twice`,
      );
    }
    seen.add(key);
  }
  const [first, ...rest] = resolved;
  if (first === undefined) {
    throw new ImageRequestRefusedError("a send names at least one variant");
  }
  return [first, ...rest];
}

/** One request — a tool call's: {@link createImageRequests} with one variant. */
export async function createImageRequest(
  input: NewImageRequest,
  runs: RunQueue,
): Promise<CreatedImageRequest> {
  const { requests } = await createImageRequests(
    {
      prompt: input.prompt,
      variants: [{ model: input.model, settings: input.settings }],
      references: input.references,
      caller: input.caller,
    },
    runs,
  );
  const [only] = requests;
  if (only === undefined || requests.length !== 1) {
    throw new Error(
      `unreachable: one variant made ${requests.length} requests`,
    );
  }
  return only;
}

/**
 * Validates a send, checks the budget and inserts its requests with their
 * pending images — the one path the endpoint and the tool share. Steps, in
 * order: each variant's model (named or default), its settings over the
 * model's defaults and their fit, no pair twice; the references (each must
 * exist: a ready image, or an attachment); then in one transaction the
 * budget reservation of every variant's estimate together (all fit, or none
 * is made), the origin rule, the rows (several variants linked as one
 * comparison) and each request's expiry job; then each request's reference
 * links and its run job (either failing fails the requests not yet started
 * at once, charged nothing). Throws
 * {@link ImageRequestRefusedError} / `ImageBudgetExceededError` for a send
 * that cannot be made.
 */
export async function createImageRequests(
  input: NewImageRequests,
  runs: RunQueue,
): Promise<CreatedImageRequests> {
  return insertSend(input, {
    now: new Date(),
    ids: undefined,
    runs,
  });
}

/**
 * Where a made request's run is queued: the machine half's `image-gen.run`
 * (a supervised job — a detached child on the computer, so this portable
 * half never loads it). Required of every made send, so no request is made
 * without its run; a recorded send's images already exist and it queues none.
 */
export interface RunQueue {
  enqueue(
    input: { requestId: ImageRequestId },
    opts: { tx: EnqueueTx },
  ): Promise<unknown>;
}

/**
 * {@link createImageRequests}' steps, with what only a recorded send
 * ({@link recordImageRequests}) sets otherwise: when it was sent, its ids, and
 * where its runs are queued (`null`: none — a recorded send's images already
 * exist).
 */
async function insertSend(
  input: NewImageRequests,
  opts: { now: Date; ids: RecordedIds | undefined; runs: RunQueue | null },
): Promise<CreatedImageRequests> {
  const variants = resolveVariants(input.variants, input.references.length);
  await assertReferencesExist(input.references);
  if (input.caller.conversationId !== null) {
    await assertConversationExists(input.caller.conversationId);
  }
  const { now } = opts;
  const created = await db.transaction(async (tx) => {
    const inserted = await reserveAndInsert(tx, {
      prompt: input.prompt,
      variants,
      references: input.references,
      origin: input.caller.kind === "studio" ? "studio" : null,
      conversationId: input.caller.conversationId,
      budgetUsd: getConfig(imageGenConfig).monthlyBudgetUsd,
      now,
      ...(opts.ids === undefined ? {} : { ids: opts.ids }),
    });
    // Enqueued with the requests: whatever happens next, a request never
    // stays queued past its deadline.
    for (const r of inserted.requests) {
      await imageGenExpireJob.enqueue(
        { requestId: r.requestId },
        { tx, runAt: new Date(now.getTime() + REQUEST_DEADLINE_MS) },
      );
    }
    return inserted;
  });
  const attachmentRefs = input.references.flatMap((r) =>
    r.kind === "attachment" ? [r.id] : [],
  );
  // Both after the commit (the link API takes no transaction), before
  // anything can run a request. Should either fail, every request not yet
  // started fails at once, charged nothing, so its reservation is let go.
  const unstarted = created.requests.map((r) => r.requestId);
  const failUnstarted = (what: string, err: unknown) =>
    withCleanup(err, () =>
      db.transaction(async (tx) => {
        for (const requestId of unstarted) {
          await settleFailed(
            tx,
            requestId,
            { kind: "internal", message: `${what}: ${messageOf(err)}` },
            { queued: 0 },
            { durationMs: null, now: new Date() },
          );
        }
      }),
    );
  for (const r of created.requests) {
    if (attachmentRefs.length === 0) break;
    try {
      await imageRequestAttachments.add(r.requestId, attachmentRefs);
    } catch (err) {
      return failUnstarted("its references could not be linked", err);
    }
  }
  // Every request runs as its own `image-gen.run` (a detached child that
  // outlives the backend), the Studio's and a tool call's alike. Every run of
  // a comparison is queued in one transaction: all of them run, or none does
  // and all fail here — never a part already charged behind a refusal the
  // user would resend.
  const runs = opts.runs;
  if (runs !== null) {
    try {
      await db.transaction(async (tx) => {
        for (const r of created.requests) {
          await runs.enqueue({ requestId: r.requestId }, { tx });
        }
      });
    } catch (err) {
      return failUnstarted("its run could not be queued", err);
    }
  }
  return {
    comparisonId: created.comparisonId,
    requests: created.requests.map((r, k) => {
      const variant = variants[k];
      if (variant === undefined) {
        throw new Error("unreachable: a request for every variant");
      }
      return {
        requestId: r.requestId,
        imageIds: r.imageIds,
        model: variant.model,
        settings: variant.settings,
        origin: created.origin,
        estimatedUsd: variant.estimatedUsd,
      };
    }),
  };
}

/**
 * Refuses a conversation this database does not hold: its images could not
 * become its attachments. (A tool call's conversation always exists — the
 * MCP server is its launching backend's.)
 */
export async function assertConversationExists(
  conversationId: string,
): Promise<void> {
  const rows = await db
    .select({ id: _conversations.id })
    .from(_conversations)
    .where(eq(_conversations.id, conversationId))
    .limit(1);
  if (rows.length === 0) {
    throw new ImageRequestRefusedError(`no conversation ${conversationId}`);
  }
}

async function assertReferencesExist(
  references: readonly ImageReference[],
): Promise<void> {
  const imageIds = references.flatMap((r) =>
    r.kind === "image" ? [r.id] : [],
  );
  const found = await imagesByIds(db, imageIds);
  for (const id of imageIds) {
    const row = found.find((i) => i.id === id);
    if (!row) throw new ImageRequestRefusedError(`no generated image ${id}`);
    // A trashed image is gone from every Studio surface (the by-id read
    // resolves it, the gallery and the chip treat it as missing): referencing
    // one is refused like a missing one. Restore it to use it. (A reference
    // trashed after its request was created still runs — readReferences reads
    // its bytes, which stay until the purge.)
    if (row.deletedAt !== null) {
      throw new ImageRequestRefusedError(
        `generated image ${id} is in the trash — restore it to use it as a reference`,
      );
    }
    if (row.state !== "ready") {
      throw new ImageRequestRefusedError(
        `generated image ${id} is ${row.state}, not ready — it cannot be a reference`,
      );
    }
  }
  for (const r of references) {
    if (r.kind !== "attachment") continue;
    const att = await getAttachment(r.id);
    if (att === null)
      throw new ImageRequestRefusedError(`no attachment ${r.id}`);
    if (!att.mime.startsWith("image/")) {
      throw new ImageRequestRefusedError(
        `attachment ${r.id} is ${att.mime}, not an image — it cannot be a reference`,
      );
    }
  }
}

/** One made image, as a run answers it. */
export interface MadeImage {
  id: string;
  attachmentId: string;
  bytes: Uint8Array;
  mime: string;
  width: number;
  height: number;
  revisedPrompt: string | null;
}

/** How a run ended. */
export type RunOutcome =
  | {
      kind: "done";
      request: RequestRow;
      /** The images made, in batch order. */
      images: MadeImage[];
      /** The batch's images the provider could not make (a partial batch), each with its error. */
      failures: FailedImage[];
    }
  | { kind: "failed"; request: RequestRow; error: ImageRequestError }
  /**
   * The provider is still making the images and handed the request off: the
   * `image-gen.collect` job settles it later (`awaitRequestSettled` waits).
   */
  | { kind: "handed-off"; request: RequestRow }
  /** Not queued when the run began: another run took it, or its deadline failed it. */
  | { kind: "not-claimed" };

/**
 * The images were made, paid for and settled `done`, but adding them to the
 * request's conversation failed. Thrown (a bug, reported) carrying the done
 * outcome, so a caller can still say what was made — an agent told only
 * "failed" would pay for the same images again.
 */
export class ImagesNotAttachedError extends Error {
  constructor(
    readonly outcome: Extract<RunOutcome, { kind: "done" }>,
    readonly reason: unknown,
  ) {
    super(
      `the images were made (${outcome.images.map((i) => i.id).join(", ")}) but adding them to conversation ${outcome.request.conversationId ?? "?"} failed: ${reason instanceof Error ? reason.message : String(reason)}`,
      { cause: reason },
    );
    this.name = "ImagesNotAttachedError";
  }
}

const EXT_BY_MIME: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
};

/**
 * Runs a queued request once: claims it (`queued` → `running`, or nothing to
 * do), reads its references, calls its provider through `generateImages`
 * (bounded by {@link RUN_TIMEOUT_MS} and `signal`), stores each image as an
 * attachment linked to its row, settles the rows, and adds the images to the
 * request's conversation. A provider failure, a deleted reference, the bound
 * or `signal` firing end as a settled `failed` request, answered; anything
 * else settles it `internal` and is thrown — a bug, so it is reported
 * ({@link runFailure}).
 */
export async function runImageRequest(
  requestId: string,
  signal: AbortSignal,
): Promise<RunOutcome> {
  const claimed = await claimRequest(db, requestId, new Date());
  if (claimed === null) return { kind: "not-claimed" };
  const startedMs = performance.now();
  const timeout = awakeTimeoutSignal(RUN_TIMEOUT_MS);
  const progress: { stage: RunStage } = { stage: { at: "references" } };
  try {
    return await runClaimed(claimed, signal, timeout, startedMs, progress);
  } catch (err) {
    return failRun(claimed, err, {
      stage: progress.stage,
      signal,
      timeout,
      timeoutMs: RUN_TIMEOUT_MS,
      durationMs: Math.round(performance.now() - startedMs),
    });
  }
}

/**
 * Settles a run (or collect) that threw ({@link runFailure}): answered as a
 * failed request, or — a bug — rethrown after the settle, so it is reported.
 */
async function failRun(
  request: RequestRow,
  err: unknown,
  at: {
    stage: RunStage;
    signal: AbortSignal;
    timeout: AbortSignal;
    timeoutMs: number;
    durationMs: number;
  },
): Promise<RunOutcome> {
  if (err instanceof ImagesNotAttachedError) throw err;
  const failure = runFailure({ err, ...at });
  const moved = await db.transaction((tx) =>
    settleFailed(
      tx,
      request.id,
      failure.error,
      { running: failure.costUsd },
      { durationMs: at.durationMs, now: new Date() },
    ),
  );
  if (!moved) await recordLateCostIfKnown(request.id, failure.costUsd);
  if (failure.bug) throw err;
  if (!moved) return { kind: "not-claimed" };
  return { kind: "failed", request, error: failure.error };
}

async function runClaimed(
  request: RequestRow,
  signal: AbortSignal,
  timeout: AbortSignal,
  startedMs: number,
  progress: { stage: RunStage },
): Promise<RunOutcome> {
  const { references, continueFrom } = await readReferences(request.references);
  progress.stage = { at: "provider" };
  const answer = await generateImages(
    {
      model: parseImageModelId(request.model),
      prompt: request.prompt,
      settings: request.settings,
      references,
      continueFrom,
    },
    anySignal([signal, timeout]),
  );
  if (answer.ok === "handoff") return handOff(request, answer);
  return settleProviderResult(
    request,
    answer,
    Math.round(performance.now() - startedMs),
    progress,
    () => new Date(),
  );
}

/**
 * Records a running request's handoff (its ticket) and enqueues its collect
 * after the provider's delay, in one transaction. Not running any more (its
 * deadline failed it meanwhile): nothing to collect — answered as it was
 * settled.
 */
async function handOff(
  request: RequestRow,
  handoff: GenerationHandoff,
): Promise<RunOutcome> {
  const stored = await db.transaction(async (tx) => {
    if (!(await storeTicket(tx, request.id, handoff.ticket))) return false;
    await imageGenCollectJob.enqueue(
      { requestId: igrIdKind.parse(request.id) },
      { tx, runAt: new Date(Date.now() + handoff.checkAfterMs) },
    );
    return true;
  });
  if (!stored) {
    const now = await requestById(db, request.id);
    if (now?.state === "done" || now?.state === "failed") {
      return settledOutcome(now);
    }
    return { kind: "not-claimed" };
  }
  return { kind: "handed-off", request };
}

/**
 * Settles a running request with its provider's answer: a whole-request
 * failure (what it billed still recorded), or its batch — each made image
 * stored as an attachment linked to its row, the rows settled, the images
 * added to the request's conversation.
 */
async function settleProviderResult(
  request: RequestRow,
  result: GenerationResult,
  durationMs: number,
  progress: { stage: RunStage },
  /** When it settles: now for a run; a recorded send's own finish. */
  settledAt: () => Date,
): Promise<RunOutcome> {
  if (!result.ok) {
    // The whole request failed, no image made: what the provider billed for
    // it (0, or unknown — the estimate) is still recorded.
    const failed = await db.transaction((tx) =>
      settleFailed(
        tx,
        request.id,
        result.error,
        { running: result.costUsd },
        {
          durationMs,
          now: settledAt(),
        },
      ),
    );
    if (!failed) {
      await recordLateCostIfKnown(request.id, result.costUsd);
      return { kind: "not-claimed" };
    }
    return { kind: "failed", request, error: result.error };
  }
  progress.stage = { at: "stored", reportedCostUsd: result.costUsd };
  const rows = await requestImages(db, request.id);
  if (rows.length !== result.slots.length) {
    throw new Error(
      `request ${request.id} has ${rows.length} image rows for ${result.slots.length} images`,
    );
  }
  const made: MadeImage[] = [];
  const ready: ReadyImage[] = [];
  const failures: FailedImage[] = [];
  for (const [index, slot] of result.slots.entries()) {
    const row = rows[index] as ImageRow;
    if (!slot.ok) {
      failures.push({ id: row.id, error: slot.error });
      continue;
    }
    const { image } = slot;
    const ext = EXT_BY_MIME[image.mime];
    if (ext === undefined) {
      throw new Error(`${request.provider} answered an image as ${image.mime}`);
    }
    const attachment = await createAttachment(
      image.bytes,
      `${row.id}.${ext}`,
      image.mime,
    );
    made.push({
      id: row.id,
      attachmentId: attachment.id,
      bytes: image.bytes,
      mime: image.mime,
      width: image.width,
      height: image.height,
      revisedPrompt: image.revisedPrompt,
    });
    ready.push({
      id: row.id,
      attachmentId: attachment.id,
      revisedPrompt: image.revisedPrompt,
      seed: image.seed,
      providerState: image.providerState,
    });
  }
  // Linked before the rows turn ready, so no ready image is ever unowned.
  // Should the rows not turn ready (the settle throws, or the deadline failed
  // the request meanwhile), the images stay failed and their bytes are let go:
  // unlinked, the orphan sweep reclaims them.
  const letGo = async () => {
    for (const m of made) await generatedImageAttachments.set(m.id, []);
  };
  let settled: RequestRow | null;
  try {
    for (const m of made) {
      await generatedImageAttachments.add(m.id, [m.attachmentId]);
    }
    settled = await db.transaction((tx) =>
      settleBatch(tx, request.id, {
        ready,
        failed: failures,
        costUsd: result.costUsd,
        durationMs,
        now: settledAt(),
      }),
    );
  } catch (err) {
    return withCleanup(err, letGo);
  }
  if (settled === null) {
    await letGo();
    await recordLateCostIfKnown(request.id, result.costUsd);
    return { kind: "not-claimed" };
  }
  if (made.length === 0) {
    const error = failures[0]?.error;
    if (error === undefined)
      throw new Error("unreachable: a batch of no slots");
    return { kind: "failed", request: settled, error };
  }
  const outcome = {
    kind: "done" as const,
    request: settled,
    images: made,
    failures,
  };
  if (settled.conversationId !== null) {
    try {
      await conversationAttachments.add(
        settled.conversationId,
        made.map((m) => m.attachmentId),
      );
    } catch (err) {
      throw new ImagesNotAttachedError(outcome, err);
    }
  }
  return outcome;
}

/**
 * A request's references as bytes, in order, and the provider state to
 * continue from: the first generated-image reference's (a provider hands it
 * on only to itself). A reference deleted since the request is a
 * {@link ReferenceGoneError}.
 */
async function readReferences(refs: readonly ImageReference[]): Promise<{
  references: ReferenceImage[];
  continueFrom: ProviderState | null;
}> {
  const images = await imagesByIds(
    db,
    refs.flatMap((r) => (r.kind === "image" ? [r.id] : [])),
  );
  const references: ReferenceImage[] = [];
  const firstImage = refs.find((r) => r.kind === "image");
  let continueFrom: ProviderState | null = null;
  for (const ref of refs) {
    let attachmentId: string;
    if (ref.kind === "image") {
      const row = images.find((i) => i.id === ref.id);
      if (!row || row.attachmentId === null) {
        throw new ReferenceGoneError(
          `the reference image ${ref.id} was deleted before the request ran`,
        );
      }
      attachmentId = row.attachmentId;
      if (ref === firstImage) {
        continueFrom = row.providerState as ProviderState | null;
      }
    } else {
      attachmentId = ref.id;
    }
    const att = await getAttachment(attachmentId);
    if (!att) {
      throw new ReferenceGoneError(
        `the reference attachment ${attachmentId} was deleted before the request ran`,
      );
    }
    references.push({
      bytes: await readAttachmentBytes(attachmentId),
      mime: att.mime,
    });
  }
  return { references, continueFrom };
}

const RequestJobInput = z.object({ requestId: igrIdKind.schema });

/**
 * Asks a handed-off request's provider about it once (`collectImages`): its
 * result settles it as a run's would; another handoff stores the new ticket
 * and enqueues the next collect. A collect cut short (its bound, the server
 * stopping) is asked again with the same ticket — the provider's task runs
 * on, and the request's deadline bounds it all. Not running, or not handed
 * off: nothing to do.
 */
export async function collectImageRequest(
  requestId: string,
  signal: AbortSignal,
): Promise<RunOutcome> {
  const request = await requestById(db, requestId);
  if (request?.state !== "running" || request.ticket === null) {
    return { kind: "not-claimed" };
  }
  const ticket = request.ticket;
  const timeout = awakeTimeoutSignal(COLLECT_TIMEOUT_MS);
  const progress: { stage: RunStage } = { stage: { at: "provider" } };
  // From the claim (another process, maybe before a sleep) to now: how long
  // the person waited for it, on the wall clock.
  const durationMs = () =>
    wallNow("human-time") - (request.startedAt ?? request.createdAt).getTime();
  try {
    const answer = await collectImages(
      {
        model: parseImageModelId(request.model),
        settings: request.settings,
        ticket,
      },
      anySignal([signal, timeout]),
    );
    if (answer.ok === "handoff") return await handOff(request, answer);
    return await settleProviderResult(
      request,
      answer,
      durationMs(),
      progress,
      () => new Date(),
    );
  } catch (err) {
    if (
      progress.stage.at === "provider" &&
      (signal.aborted || timeout.aborted)
    ) {
      return handOff(request, {
        ok: "handoff",
        ticket,
        checkAfterMs: RECHECK_AFTER_CUT_MS,
      });
    }
    return failRun(request, err, {
      stage: progress.stage,
      signal,
      timeout,
      timeoutMs: COLLECT_TIMEOUT_MS,
      durationMs: durationMs(),
    });
  }
}

/**
 * A settled request as a run answers it: `done` with its made images (bytes
 * read back from their attachments) and its failed ones, or `failed` with its
 * error. For a caller that waited on a handed-off request
 * (`awaitRequestSettled`): the collect that settled it added the images to
 * its conversation, and they are added again here (idempotent), so a collect
 * that failed to add them fails this caller as a run would
 * (`ImagesNotAttachedError`) instead of answering images the conversation
 * does not hold.
 */
export async function settledOutcome(
  request: RequestRow,
): Promise<Extract<RunOutcome, { kind: "done" | "failed" }>> {
  if (request.state === "failed") {
    const error = request.error;
    if (error === null) {
      throw new Error(`request ${request.id} failed with no error recorded`);
    }
    return { kind: "failed", request, error };
  }
  if (request.state !== "done") {
    throw new Error(`request ${request.id} is ${request.state}, not settled`);
  }
  const images: MadeImage[] = [];
  const failures: FailedImage[] = [];
  for (const row of await requestImages(db, request.id)) {
    if (row.state === "failed") {
      if (row.error === null) {
        throw new Error(`image ${row.id} failed with no error recorded`);
      }
      failures.push({ id: row.id, error: row.error });
      continue;
    }
    if (row.state !== "ready" || row.attachmentId === null) {
      throw new Error(
        `image ${row.id} of done request ${request.id} is ${row.state}`,
      );
    }
    const att = await getAttachment(row.attachmentId);
    if (att === null) {
      throw new Error(
        `image ${row.id}'s attachment ${row.attachmentId} vanished`,
      );
    }
    images.push({
      id: row.id,
      attachmentId: row.attachmentId,
      bytes: await readAttachmentBytes(row.attachmentId),
      mime: att.mime,
      width: row.width,
      height: row.height,
      revisedPrompt: row.revisedPrompt,
    });
  }
  const outcome = { kind: "done" as const, request, images, failures };
  if (request.conversationId !== null) {
    try {
      await conversationAttachments.add(
        request.conversationId,
        images.map((m) => m.attachmentId),
      );
    } catch (err) {
      throw new ImagesNotAttachedError(outcome, err);
    }
  }
  return outcome;
}

/**
 * Collects a request its provider handed off — enqueued by the handoff, in
 * its transaction, after the provider's delay; each collect that finds it
 * still running enqueues the next. The provider has no change signal a
 * desktop can receive (Runware: webhooks only), so a timed re-check is the
 * one way to learn it finished; the request's expiry bounds the checks.
 * Idempotent (a settle is conditional on `running`), so a retry is safe.
 */
export const imageGenCollectJob = defineJob({
  name: "image-gen.collect",
  description:
    "Checks whether an image generation that outlasted its provider's answer window has finished, and stores its images once it has.",
  hold: "seconds",
  input: RequestJobInput,
  event: z.never(),
  dedup: { key: (input) => input.requestId },
  maxAttempts: 3,
  run: async ({ input, ctx }) => {
    await collectImageRequest(input.requestId, ctx.signal);
  },
});

/**
 * Fails a request still unsettled at its deadline (its run's process died):
 * a queued one was never charged; a running one may have been (unknown — the
 * spend counts its estimate).
 */
export const imageGenExpireJob = defineJob({
  name: "image-gen.expire",
  description:
    "Marks an image generation request as interrupted when it never finished, so its placeholder tiles do not stay pending.",
  hold: "instant",
  input: RequestJobInput,
  event: z.never(),
  dedup: { key: (input) => input.requestId },
  run: async ({ input }) => {
    await db.transaction((tx) =>
      settleFailed(
        tx,
        input.requestId,
        { kind: "interrupted" },
        { queued: 0, running: null },
        { durationMs: null, now: new Date() },
      ),
    );
  },
});

/**
 * A run that lost the race to its deadline still books what its provider
 * billed, when the provider said ({@link recordLateCost}).
 */
async function recordLateCostIfKnown(
  requestId: string,
  costUsd: number | null,
): Promise<void> {
  if (costUsd !== null) await recordLateCost(db, requestId, costUsd);
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Runs `cleanup` after `err` and throws `err` — or, when the cleanup throws
 * too, both (an `AggregateError`, `err` first), so the cause is never hidden
 * behind its cleanup's failure.
 */
async function withCleanup(
  err: unknown,
  cleanup: () => Promise<unknown>,
): Promise<never> {
  try {
    await cleanup();
  } catch (cleanupErr) {
    throw new AggregateError(
      [err, cleanupErr],
      `${messageOf(err)} (and its cleanup failed: ${messageOf(cleanupErr)})`,
    );
  }
  throw err;
}

/** One image of a recorded send, as its provider made it. */
export interface RecordedImage {
  id: ImageId;
  bytes: Uint8Array;
  mime: string;
  width: number;
  height: number;
  revisedPrompt: string | null;
}

/** One variant of a recorded send: its request and what it made and billed. */
export interface RecordedVariant {
  requestId: ImageRequestId;
  /** `<provider>/<key>` — an installed model, or the send is refused. */
  model: string;
  /** The knobs set; the count is the images'. */
  settings: Omit<SettingsInput, "count">;
  /** At least one, in batch order. */
  images: readonly RecordedImage[];
  /** What the provider billed (`null`: unknown — the spend counts the estimate). */
  costUsd: number | null;
  /** How long the provider took. */
  durationMs: number;
}

/**
 * A send whose images were made elsewhere (a fixture's — the website demo's
 * seed): its prompt, references and caller as a live send has them, when it
 * was sent, its ids, and each variant's images.
 */
export interface RecordedImageSend {
  prompt: string;
  references: readonly ImageReference[];
  caller: ImageRequestCaller;
  sentAt: Date;
  /** Several variants are one comparison, which needs its id. */
  comparisonId: ImageComparisonId | null;
  variants: readonly [RecordedVariant, ...RecordedVariant[]];
}

/**
 * Records a send whose images were made elsewhere, through the very steps a
 * live one takes — the model, settings and fit checks, the references and
 * conversation, the budget reservation and origin rule, the pending rows and
 * expiry ({@link createImageRequests}' path, at `sentAt`, under the given
 * ids), then each request claimed and settled with its images as a provider
 * answer (the run's own settle: attachments linked, rows ready, cost, the
 * conversation's attachments) — so its rows are a ready request's, never
 * hand-written. Answers each request's done outcome, in variant order.
 */
export async function recordImageRequests(
  send: RecordedImageSend,
): Promise<Extract<RunOutcome, { kind: "done" }>[]> {
  const created = await insertSend(
    {
      prompt: send.prompt,
      variants: send.variants.map((v) => ({
        model: v.model,
        settings: { ...v.settings, count: v.images.length },
      })),
      references: send.references,
      caller: send.caller,
    },
    {
      now: send.sentAt,
      ids: {
        comparisonId: send.comparisonId,
        requests: send.variants.map((v) => ({
          requestId: v.requestId,
          imageIds: v.images.map((i) => i.id),
        })),
      },
      runs: null,
    },
  );
  const outcomes: Extract<RunOutcome, { kind: "done" }>[] = [];
  for (const [k, variant] of send.variants.entries()) {
    const requestId = created.requests[k]!.requestId;
    const claimed = await claimRequest(db, requestId, send.sentAt);
    if (claimed === null) {
      throw new Error(`recorded request ${requestId} was not queued`);
    }
    const finishedAt = new Date(send.sentAt.getTime() + variant.durationMs);
    const outcome = await settleProviderResult(
      claimed,
      {
        ok: true,
        costUsd: variant.costUsd,
        slots: variant.images.map((image) => ({
          ok: true as const,
          image: {
            bytes: image.bytes,
            mime: image.mime,
            width: image.width,
            height: image.height,
            revisedPrompt: image.revisedPrompt,
            seed: null,
            providerState: null,
          },
        })),
      },
      variant.durationMs,
      { stage: { at: "provider" } },
      () => finishedAt,
    );
    if (outcome.kind !== "done") {
      throw new Error(
        `recorded request ${requestId} did not settle done (${outcome.kind})`,
      );
    }
    outcomes.push(outcome);
  }
  return outcomes;
}

/**
 * The JSON summary `generate_image` answers after its image blocks, for a
 * done run: each image's id, attachment route and file, the model, settings,
 * what it billed and the month's spend after it. The tool's, and a recorded
 * agent call's transcript (the demo's), from this one assembly.
 */
export async function generateImageAnswerOf(
  outcome: Extract<RunOutcome, { kind: "done" }>,
  modelLabel: string,
): Promise<GenerateImageAnswer> {
  const images = [];
  for (const image of outcome.images) {
    const att = await getAttachment(image.attachmentId);
    if (!att) throw new Error(`attachment ${image.attachmentId} vanished`);
    images.push({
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
  return {
    request: outcome.request.id,
    images,
    ...(outcome.failures.length === 0
      ? {}
      : {
          // A partial batch: these images were not made (each its own reason).
          notMade: outcome.failures.map((f) => ({
            id: f.id,
            reason: describeRequestError(f.error, modelLabel),
          })),
        }),
    model: outcome.request.model,
    settings: outcome.request.settings,
    costUsd: outcome.request.costUsd,
    monthSpendUsd: await monthSpendUsd(db, spendMonthOf(new Date())),
  };
}
