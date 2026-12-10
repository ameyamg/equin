import { and, asc, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import type { Db } from "@plugins/database/server";
import {
  modelPixels,
  type GenerationSettings,
  type ImageModel,
} from "@plugins/media/plugins/image-gen/plugins/providers/core";
import {
  igcIdKind,
  igrIdKind,
  imgIdKind,
  spendMonthRange,
  type ImageComparisonId,
  type ImageId,
  type ImageOrigin,
  type ImageReference,
  type ImageRequestError,
  type ImageRequestId,
} from "../../core";
import {
  _attempts,
  _conversations,
} from "@plugins/tasks/plugins/tasks-core/server";
import { tasksSubject } from "@plugins/tasks/plugins/task-subject/server";
import { IMAGE_REQUEST_SUBJECT_KIND } from "../../core";
import { _imageGenImages, _imageGenRequests } from "./tables";

// The SQL of image records, each function over the executor it is handed —
// the app's `db`, a transaction, or a test's throwaway database — so
// `store.test.ts` runs exactly this SQL against a real Postgres.

type Exec = Db | Parameters<Parameters<Db["transaction"]>[0]>[0];

export type RequestRow = typeof _imageGenRequests.$inferSelect;
export type ImageRow = typeof _imageGenImages.$inferSelect;

/**
 * The advisory-lock key every budget reservation takes (transaction-scoped),
 * so two requests never both fit under the same remaining budget.
 */
const BUDGET_LOCK_KEY = 0x1_6e_67_72; // "igr"

/**
 * What `month`'s requests cost (`YYYY-MM`, UTC): each request's recorded cost,
 * or its estimate while the cost is unknown — an unsettled request (the
 * reservation), a provider that reported none, a run that may have been
 * charged before it failed. A request known not to have been charged records
 * 0 (`settleFailed`'s `from`).
 */
export async function monthSpendUsd(
  exec: Exec,
  month: string,
): Promise<number> {
  const { start, end } = spendMonthRange(month);
  const r = _imageGenRequests;
  const [row] = await exec
    .select({
      usd: sql`coalesce(sum(coalesce(${r.costUsd}, ${r.estimatedUsd})), 0)`.mapWith(
        Number,
      ),
    })
    .from(r)
    .where(and(gte(r.createdAt, start), lt(r.createdAt, end)));
  if (!row) throw new Error("unreachable: an aggregate answers one row");
  return row.usd;
}

/** Whether `conversationId` already holds a Studio request — then its tool calls are `studio` too. */
export async function conversationHoldsStudioRequest(
  exec: Exec,
  conversationId: string,
): Promise<boolean> {
  const r = _imageGenRequests;
  const rows = await exec
    .select({ id: r.id })
    .from(r)
    .where(and(eq(r.conversationId, conversationId), eq(r.origin, "studio")))
    .limit(1);
  return rows.length > 0;
}

/**
 * Whether `conversationId` runs a task launched about an image request
 * (subject kind {@link IMAGE_REQUEST_SUBJECT_KIND}) — a thread iterating on
 * images, so its tool calls are `studio` from its first one, even when the
 * request it is about is an agent's (it cannot hold that one: D6).
 */
export async function conversationIsAboutImageRequest(
  exec: Exec,
  conversationId: string,
): Promise<boolean> {
  const s = tasksSubject.table;
  const rows = await exec
    .select({ id: _conversations.id })
    .from(_conversations)
    .innerJoin(_attempts, eq(_attempts.id, _conversations.attemptId))
    .innerJoin(s, eq(s.taskId, _attempts.taskId))
    .where(
      and(
        eq(_conversations.id, conversationId),
        eq(s.subjectKind, IMAGE_REQUEST_SUBJECT_KIND),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

/** A request the monthly budget cannot take, in words. */
export class ImageBudgetExceededError extends Error {
  constructor(
    readonly spentUsd: number,
    readonly budgetUsd: number,
    readonly estimateUsd: number,
  ) {
    super(
      `Monthly image budget reached: $${spentUsd.toFixed(2)} of $${budgetUsd.toFixed(2)} spent this month, and this request is estimated at $${estimateUsd.toFixed(2)}. The user can raise it in Settings → Config → Image generation.`,
    );
    this.name = "ImageBudgetExceededError";
  }
}

/** One request of an insert: its model, its settings and the estimate reserved for it. */
export interface VariantInsert {
  model: ImageModel;
  settings: GenerationSettings;
  estimatedUsd: number;
}

export interface RequestInsert {
  prompt: string;
  /**
   * One request each, in order. Several are one comparison: a minted
   * `comparisonId`, each request its index — the shape cannot say a
   * comparison of one.
   */
  variants: readonly [VariantInsert, ...VariantInsert[]];
  references: readonly ImageReference[];
  /** `null`: the origin rule decides (a tool call — `studio` iff its conversation holds one). */
  origin: ImageOrigin | null;
  conversationId: string | null;
  budgetUsd: number;
  now: Date;
  /**
   * The ids to insert under, given by the caller (a recorded send —
   * {@link RecordedIds}); absent: minted here, as every live request is.
   */
  ids?: RecordedIds;
}

/**
 * The ids of a send recorded from elsewhere (a fixture's): its comparison
 * (`null` for one variant, else required) and, per variant in order, its
 * request and its images' ids — one per image of its `count`.
 */
export interface RecordedIds {
  comparisonId: ImageComparisonId | null;
  requests: readonly {
    requestId: ImageRequestId;
    imageIds: readonly ImageId[];
  }[];
}

/** One inserted request. */
export interface InsertedRequest {
  requestId: ImageRequestId;
  imageIds: ImageId[];
}

/**
 * Inside `tx`: take the budget lock, refuse a send whose variants' estimates
 * together would take the month past `budgetUsd`
 * ({@link ImageBudgetExceededError} — none of them is made), decide the
 * origin, and insert each variant's request (`queued`) with its `count`
 * pending images — several variants linked as one comparison.
 */
export async function reserveAndInsert(
  tx: Exec,
  input: RequestInsert,
): Promise<{
  comparisonId: ImageComparisonId | null;
  requests: InsertedRequest[];
  origin: ImageOrigin;
}> {
  await tx.execute(sql`select pg_advisory_xact_lock(${BUDGET_LOCK_KEY})`);
  const spent = await monthSpendUsd(tx, input.now.toISOString().slice(0, 7));
  const estimatedUsd = input.variants.reduce((s, v) => s + v.estimatedUsd, 0);
  if (spent + estimatedUsd > input.budgetUsd) {
    throw new ImageBudgetExceededError(spent, input.budgetUsd, estimatedUsd);
  }
  const origin: ImageOrigin =
    input.origin ??
    (input.conversationId !== null &&
    ((await conversationHoldsStudioRequest(tx, input.conversationId)) ||
      (await conversationIsAboutImageRequest(tx, input.conversationId)))
      ? "studio"
      : "agent");
  const ids = input.ids;
  if (ids !== undefined) assertRecordedIds(ids, input.variants);
  const comparisonId =
    input.variants.length > 1 ? (ids?.comparisonId ?? igcIdKind.mint()) : null;
  const requests: InsertedRequest[] = [];
  for (const [k, variant] of input.variants.entries()) {
    const comparisonIndex = comparisonId === null ? null : k;
    const given = ids?.requests[k];
    const requestId = given?.requestId ?? igrIdKind.mint();
    const size = modelPixels(variant.model, variant.settings.size);
    const imageIds =
      given === undefined
        ? Array.from({ length: variant.settings.count }, () => imgIdKind.mint())
        : [...given.imageIds];
    await tx.insert(_imageGenRequests).values({
      id: requestId,
      prompt: input.prompt,
      model: variant.model.id,
      provider: variant.model.provider,
      settings: variant.settings,
      references: [...input.references],
      origin,
      conversationId: input.conversationId,
      state: "queued",
      error: null,
      estimatedUsd: variant.estimatedUsd,
      costUsd: null,
      durationMs: null,
      ticket: null,
      comparisonId,
      comparisonIndex,
      createdAt: input.now,
      startedAt: null,
      finishedAt: null,
    });
    await tx.insert(_imageGenImages).values(
      imageIds.map((id, index) => ({
        id,
        requestId,
        index,
        state: "pending" as const,
        attachmentId: null,
        width: size.width,
        height: size.height,
        revisedPrompt: null,
        seed: null,
        providerState: null,
        costUsd: null,
        error: null,
        prompt: input.prompt,
        model: variant.model.id,
        provider: variant.model.provider,
        settings: variant.settings,
        origin,
        conversationId: input.conversationId,
        comparisonId,
        comparisonIndex,
        createdAt: input.now,
      })),
    );
    requests.push({ requestId, imageIds });
  }
  return { comparisonId, requests, origin };
}

/**
 * Recorded ids that fit the send, or a throw naming the misfit: a comparison
 * id exactly when there are several variants, one request per variant, one
 * image id per image of its count.
 */
function assertRecordedIds(
  ids: RecordedIds,
  variants: readonly VariantInsert[],
): void {
  if ((ids.comparisonId !== null) !== variants.length > 1) {
    throw new Error(
      `a recorded send of ${variants.length} variant(s) ${variants.length > 1 ? "needs" : "takes no"} comparison id`,
    );
  }
  if (ids.requests.length !== variants.length) {
    throw new Error(
      `a recorded send names ${ids.requests.length} request id(s) for ${variants.length} variant(s)`,
    );
  }
  for (const [k, variant] of variants.entries()) {
    const n = ids.requests[k]!.imageIds.length;
    if (n !== variant.settings.count) {
      throw new Error(
        `recorded request ${ids.requests[k]!.requestId} names ${n} image id(s) for a count of ${variant.settings.count}`,
      );
    }
  }
}

/**
 * The channel a request's settle NOTIFYs, its payload the request id (`igr-…`):
 * how a caller waiting on a request (`awaitRequestSettled`) hears it settle
 * — delivered when the settling transaction commits, never before.
 */
export const IMAGE_REQUEST_SETTLED_CHANNEL = "image_gen_request_settled";

async function notifySettled(tx: Exec, requestId: string): Promise<void> {
  await tx.execute(
    sql`select pg_notify(${IMAGE_REQUEST_SETTLED_CHANNEL}, ${requestId})`,
  );
}

/** One request, or `null` when there is none. */
export async function requestById(
  exec: Exec,
  requestId: string,
): Promise<RequestRow | null> {
  const r = _imageGenRequests;
  const [row] = await exec
    .select()
    .from(r)
    .where(eq(r.id, igrIdKind.key(requestId)));
  return row ?? null;
}

/**
 * Records that a running request's provider handed it off (`ticket`: what to
 * ask it with). `false` when the request is not running any more (its
 * deadline failed it meanwhile) — nothing to collect then.
 */
export async function storeTicket(
  exec: Exec,
  requestId: string,
  ticket: NonNullable<RequestRow["ticket"]>,
): Promise<boolean> {
  const r = _imageGenRequests;
  const rows = await exec
    .update(r)
    .set({ ticket })
    .where(and(eq(r.id, igrIdKind.key(requestId)), eq(r.state, "running")))
    .returning({ id: r.id });
  return rows.length > 0;
}

/**
 * Claims a queued request for its one run: `queued` → `running`. `null` when
 * it is not queued any more (it ran, or its deadline failed it) — the caller
 * then does nothing.
 */
export async function claimRequest(
  exec: Exec,
  requestId: string,
  now: Date,
): Promise<RequestRow | null> {
  const r = _imageGenRequests;
  const [row] = await exec
    .update(r)
    .set({ state: "running", startedAt: now })
    .where(and(eq(r.id, igrIdKind.key(requestId)), eq(r.state, "queued")))
    .returning();
  return row ?? null;
}

/** A request's images, in batch order. */
export async function requestImages(
  exec: Exec,
  requestId: string,
): Promise<ImageRow[]> {
  const i = _imageGenImages;
  return exec
    .select()
    .from(i)
    .where(eq(i.requestId, igrIdKind.key(requestId)))
    .orderBy(asc(i.index));
}

/** The images `ids` names (any order). */
export async function imagesByIds(
  exec: Exec,
  ids: readonly string[],
): Promise<ImageRow[]> {
  if (ids.length === 0) return [];
  const i = _imageGenImages;
  return exec
    .select()
    .from(i)
    .where(
      inArray(
        i.id,
        ids.map((id) => imgIdKind.key(id)),
      ),
    );
}

export interface ReadyImage {
  id: string;
  attachmentId: string;
  revisedPrompt: string | null;
  seed: number | null;
  providerState: ImageRow["providerState"];
}

/** One image of a batch the provider could not make, with its own error. */
export interface FailedImage {
  id: string;
  error: ImageRequestError;
}

/**
 * Settles a running request whose batch ran: each made image `ready` with its
 * attachment, each failed one `failed` with its own error, and the request
 * `done` when it made any (else `failed`, with the first image's error),
 * recording what the whole batch billed (`null`: unknown — the spend counts
 * the estimate). Locks the request row first; `null` when it is not running
 * any more (its deadline failed it meanwhile), else the settled request (its
 * `conversationId` as of the settle — an `attach` is serialized against it by
 * the same row lock).
 */
export async function settleBatch(
  tx: Exec,
  requestId: string,
  batch: {
    ready: readonly ReadyImage[];
    failed: readonly FailedImage[];
    costUsd: number | null;
    durationMs: number;
    now: Date;
  },
): Promise<RequestRow | null> {
  const r = _imageGenRequests;
  const i = _imageGenImages;
  const key = igrIdKind.key(requestId);
  const first = batch.failed[0];
  const madeAny = batch.ready.length > 0;
  if (!madeAny && first === undefined) {
    throw new Error(`request ${requestId} settled with no image at all`);
  }
  const [locked] = await tx
    .select({ state: r.state })
    .from(r)
    .where(eq(r.id, key))
    .for("update");
  if (locked?.state !== "running") return null;
  // An image's cost is its share of what the batch billed: the made images
  // share it (the failed attempts were paid for them); a batch that made
  // none splits it over its failed images.
  const sharers = madeAny ? batch.ready.length : batch.failed.length;
  const share = batch.costUsd === null ? null : batch.costUsd / sharers;
  for (const image of batch.ready) {
    await tx
      .update(i)
      .set({
        state: "ready",
        attachmentId: image.attachmentId,
        revisedPrompt: image.revisedPrompt,
        seed: image.seed,
        providerState: image.providerState,
        costUsd: share,
      })
      .where(and(eq(i.id, imgIdKind.key(image.id)), eq(i.requestId, key)));
  }
  for (const image of batch.failed) {
    await tx
      .update(i)
      .set({
        state: "failed",
        error: image.error,
        costUsd: madeAny ? null : share,
      })
      .where(and(eq(i.id, imgIdKind.key(image.id)), eq(i.requestId, key)));
  }
  const [row] = await tx
    .update(r)
    .set({
      state: madeAny ? "done" : "failed",
      error: madeAny ? null : (first?.error ?? null),
      costUsd: batch.costUsd,
      durationMs: batch.durationMs,
      ticket: null,
      finishedAt: batch.now,
    })
    .where(eq(r.id, key))
    .returning();
  await notifySettled(tx, requestId);
  return row ?? null;
}

/**
 * The states a failure may settle a request from, each with the cost it
 * records there: a number when known (0: never charged), `null` when unknown
 * (the month's spend counts the estimate).
 */
export type FailFrom = Partial<Record<"queued" | "running", number | null>>;

/**
 * Inside `tx`: settles a request as failed, only from a state `from` names
 * (recording that state's cost), its images `failed` with the error. Answers
 * whether it moved (a request already settled stays as it was).
 */
export async function settleFailed(
  tx: Exec,
  requestId: string,
  error: ImageRequestError,
  from: FailFrom,
  opts: { durationMs: number | null; now: Date },
): Promise<boolean> {
  const r = _imageGenRequests;
  const i = _imageGenImages;
  const key = igrIdKind.key(requestId);
  const [locked] = await tx
    .select({ state: r.state })
    .from(r)
    .where(eq(r.id, key))
    .for("update");
  if (
    !locked ||
    (locked.state !== "queued" && locked.state !== "running") ||
    !(locked.state in from)
  ) {
    return false;
  }
  const costUsd = from[locked.state] ?? null;
  await tx
    .update(r)
    .set({
      state: "failed",
      error,
      costUsd,
      durationMs: opts.durationMs,
      ticket: null,
      finishedAt: opts.now,
    })
    .where(eq(r.id, key));
  await tx
    .update(i)
    .set({ state: "failed", error })
    .where(eq(i.requestId, key));
  await notifySettled(tx, requestId);
  return true;
}

/**
 * Records what a run's provider call billed on a request its deadline failed
 * while the call ran (settled `failed` with no cost: the spend counted its
 * estimate). Only then — a request with a recorded cost keeps it.
 */
export async function recordLateCost(
  exec: Exec,
  requestId: string,
  costUsd: number,
): Promise<void> {
  const r = _imageGenRequests;
  await exec
    .update(r)
    .set({ costUsd })
    .where(
      and(
        eq(r.id, igrIdKind.key(requestId)),
        eq(r.state, "failed"),
        isNull(r.costUsd),
      ),
    );
}

/**
 * Inside `tx`: gives a request its conversation (and its images the same),
 * when it has none or already this one.
 */
export async function attachConversation(
  tx: Exec,
  requestId: string,
  conversationId: string,
): Promise<
  | { kind: "missing" }
  | { kind: "taken"; by: string }
  | { kind: "attached"; request: RequestRow }
> {
  const r = _imageGenRequests;
  const i = _imageGenImages;
  const key = igrIdKind.key(requestId);
  const [locked] = await tx
    .select({ conversationId: r.conversationId })
    .from(r)
    .where(eq(r.id, key))
    .for("update");
  if (!locked) return { kind: "missing" };
  if (
    locked.conversationId !== null &&
    locked.conversationId !== conversationId
  ) {
    return { kind: "taken", by: locked.conversationId };
  }
  const [request] = await tx
    .update(r)
    .set({ conversationId })
    .where(eq(r.id, key))
    .returning();
  await tx.update(i).set({ conversationId }).where(eq(i.requestId, key));
  if (!request) throw new Error("unreachable: the row is locked");
  return { kind: "attached", request };
}
