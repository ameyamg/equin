import { z } from "zod";
import { nullable, type FieldsRecord } from "@plugins/fields/core";
import { dateField } from "@plugins/fields/plugins/date/plugins/config/core";
import { floatField } from "@plugins/fields/plugins/float/plugins/config/core";
import { intField } from "@plugins/fields/plugins/int/plugins/config/core";
import { jsonField } from "@plugins/fields/plugins/json/plugins/config/core";
import {
  enumTextField,
  textField,
} from "@plugins/fields/plugins/text/plugins/config/core";
import { idKindField } from "@plugins/ids/core";
import { entityRef } from "@plugins/infra/plugins/entities/core";
import { attachmentLinkFields } from "@plugins/infra/plugins/attachments/core";
import {
  cappedList,
  cappedRecord,
} from "@plugins/packages/plugins/list-bound/core";
import {
  GenerationSettingsSchema,
  ImageProviderIdSchema,
} from "@plugins/media/plugins/image-gen/plugins/providers/core";
import { igcIdKind, igrIdKind, imgIdKind } from "./id-kinds";

/**
 * Who asked for a request — what the gallery's Mine / From agents sources
 * filter on:
 * - `studio`: the Studio's endpoint, or a tool call from a conversation that
 *   already holds a `studio` request, or whose task was launched about an
 *   image request (`IMAGE_REQUEST_SUBJECT_KIND`) — a Studio thread;
 * - `agent`: every other tool call.
 */
export const IMAGE_ORIGINS = ["studio", "agent"] as const;
export type ImageOrigin = (typeof IMAGE_ORIGINS)[number];

/** A request's lifecycle: created → claimed by its one run → settled. */
export const IMAGE_REQUEST_STATES = [
  "queued",
  "running",
  "done",
  "failed",
] as const;
export type ImageRequestState = (typeof IMAGE_REQUEST_STATES)[number];

/** An image's: a pending tile until its request settles. */
export const IMAGE_STATES = ["pending", "ready", "failed"] as const;
export type ImageState = (typeof IMAGE_STATES)[number];

/** The most reference images one request may name (the tool's and the endpoint's bound). */
export const MAX_IMAGE_REFERENCES = 16;

/**
 * A reference image as a request records it: a generated image (`img-…`, its
 * bytes its attachment, its provider state carried as `continueFrom`), or any
 * attachment (an upload, a file the tool read).
 */
export const ImageReferenceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("image"), id: imgIdKind.schema }),
  z.object({ kind: z.literal("attachment"), id: z.string().uuid() }),
]);
export type ImageReference = z.infer<typeof ImageReferenceSchema>;
export const ImageReferencesSchema = cappedList(ImageReferenceSchema, {
  max: MAX_IMAGE_REFERENCES,
});

/** A provider's multi-turn state, stamped with its provider (`ProviderState`). */
export const StoredProviderStateSchema = z.object({
  provider: ImageProviderIdSchema,
  state: z.unknown(),
});

/**
 * A provider's ticket for a request it handed off (`ProviderTicket`): flat
 * JSON, a handful of keys (Runware: its task UUID, the checks made, when).
 */
export const StoredProviderTicketSchema = cappedRecord(
  z.union([z.string(), z.number(), z.boolean(), z.null()]),
  { max: 16 },
);

/**
 * Why a request failed: the provider's own answer (`ProviderError`), or one of
 * ours — `interrupted` (its run never settled by its deadline: the process
 * running it died) and `internal` (a bug: a provider broke its contract, a
 * reference vanished, a write failed — thrown on too, so it is reported).
 */
export const ImageRequestErrorSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("not-connected") }),
  z.object({ kind: z.literal("key-refused") }),
  z.object({ kind: z.literal("out-of-credit") }),
  z.object({ kind: z.literal("content-rejected"), message: z.string() }),
  z.object({ kind: z.literal("invalid-request"), message: z.string() }),
  z.object({
    kind: z.literal("provider-failed"),
    message: z.string(),
    retryable: z.boolean(),
  }),
  z.object({ kind: z.literal("interrupted") }),
  z.object({ kind: z.literal("internal"), message: z.string() }),
]);
export type ImageRequestError = z.infer<typeof ImageRequestErrorSchema>;

/**
 * One generation request — the batch one call made (`image_gen_requests`).
 *
 * - `model` / `provider` — the model id and its provider, kept as text: a
 *   model may later leave the catalog, its records stay.
 * - `references` — the reference images, in the order given.
 * - `conversationId` — the conversation that made it, or the Studio thread it
 *   was later given (`attach`); `null` for a Studio request no thread holds yet.
 * - `estimatedUsd` — the estimate the budget check reserved; `costUsd` the
 *   provider's own figure once it answered (`null` when it reports none).
 * - `ticket` — while `running` and handed off by its provider (still making
 *   the images, with no way to wait on it): what the `image-gen.collect` job
 *   asks the provider about it with; `null` otherwise.
 * - `startedAt` / `finishedAt` / `durationMs` — the run's claim, its settle,
 *   and the provider's time on it (from the claim, for a handed-off one).
 * - `comparisonId` / `comparisonIndex` — for a request that is one variant of
 *   a comparison (one Studio send over several (model, quality) pairs): the
 *   comparison, and this variant's place in it (0-based, the order the pairs
 *   were sent in). Both `null` for a request made alone.
 */
export const imageRequestFields = {
  id: idKindField(igrIdKind),
  prompt: textField({ label: "Prompt", primary: true }),
  model: textField({ label: "Model" }),
  provider: textField({ label: "Provider" }),
  settings: jsonField({ label: "Settings", schema: GenerationSettingsSchema }),
  references: jsonField({
    label: "References",
    schema: ImageReferencesSchema,
  }),
  origin: enumTextField(IMAGE_ORIGINS, { label: "Origin" }),
  conversationId: nullable(textField({ label: "Conversation" })),
  state: enumTextField(IMAGE_REQUEST_STATES, { label: "State" }),
  error: nullable(
    jsonField({ label: "Error", schema: ImageRequestErrorSchema }),
  ),
  estimatedUsd: floatField({ label: "Estimated cost (USD)" }),
  costUsd: nullable(floatField({ label: "Cost (USD)" })),
  durationMs: nullable(intField({ label: "Duration (ms)" })),
  ticket: nullable(
    jsonField({ label: "Provider ticket", schema: StoredProviderTicketSchema }),
  ),
  comparisonId: nullable(idKindField(igcIdKind, { label: "Comparison" })),
  comparisonIndex: nullable(intField({ label: "Variant" })),
  createdAt: dateField({ label: "Created" }),
  startedAt: nullable(dateField({ label: "Started" })),
  finishedAt: nullable(dateField({ label: "Finished" })),
} satisfies FieldsRecord;

/**
 * One generated image (`image_gen_images`). Its request's rows are inserted
 * `pending` before the provider is called, so a gallery's pending tiles are
 * ordinary rows. The request fields a gallery filters, sorts and draws on
 * (`prompt`, `model`, `provider`, `settings`, `origin`, `conversationId`,
 * `createdAt`) are copied onto each image — one table to serve, no join; the
 * request writes both in one statement whenever one of them changes
 * (`conversationId` on attach). `comparisonId` / `comparisonIndex` are copied
 * the same way, so a gallery draws a comparison's lanes from one read.
 *
 * - `width` / `height` — the preset's pixels: exactly what a ready image is
 *   (the provider contract), so a tile's aspect never changes.
 * - `attachmentId` — the bytes (`GET /api/attachments/:id`), set iff `ready`.
 * - `providerState` — opaque, handed back as `continueFrom` when a later
 *   request references this image.
 * - `costUsd` — its share of what its request billed: the made images share
 *   it, a failed one has none — unless none was made, then the failed share it.
 * - `error` — its request's, once failed.
 * - `deletedAt` / `trashEntryId` — set together when the user moves it to the
 *   trash (`infra/trash`, source `IMAGE_TRASH_SOURCE`): a trashed image
 *   leaves every `image-gen.images` read that does not ask about `trashed`
 *   and lists under `{ trashed: true }` until it is restored, or purged (its
 *   row deleted) after 30 days or on Delete permanently.
 */
export const generatedImageFields = {
  id: idKindField(imgIdKind),
  requestId: idKindField(igrIdKind, { label: "Request" }),
  index: intField({ label: "Index" }),
  state: enumTextField(IMAGE_STATES, { label: "State" }),
  attachmentId: nullable(textField({ label: "Image" })),
  width: intField({ label: "Width" }),
  height: intField({ label: "Height" }),
  revisedPrompt: nullable(textField({ label: "Revised prompt" })),
  seed: nullable(floatField({ label: "Seed" })),
  providerState: nullable(
    jsonField({ label: "Provider state", schema: StoredProviderStateSchema }),
  ),
  costUsd: nullable(floatField({ label: "Cost (USD)" })),
  error: nullable(
    jsonField({ label: "Error", schema: ImageRequestErrorSchema }),
  ),
  prompt: textField({ label: "Prompt", primary: true }),
  model: textField({ label: "Model" }),
  provider: textField({ label: "Provider" }),
  settings: jsonField({ label: "Settings", schema: GenerationSettingsSchema }),
  origin: enumTextField(IMAGE_ORIGINS, { label: "Origin" }),
  conversationId: nullable(textField({ label: "Conversation" })),
  comparisonId: nullable(idKindField(igcIdKind, { label: "Comparison" })),
  comparisonIndex: nullable(intField({ label: "Variant" })),
  createdAt: dateField({ label: "Created" }),
  deletedAt: nullable(dateField({ label: "Trashed" })),
  trashEntryId: nullable(textField({ label: "Trash entry" })),
} satisfies FieldsRecord;

/** The `infra/trash` source a trashed image's ledger entry names. */
export const IMAGE_TRASH_SOURCE = "image-gen-images";

export const imageRequestsEntityRef = entityRef(
  "image_gen_requests",
  imageRequestFields,
);
export const generatedImagesEntityRef = entityRef(
  "image_gen_images",
  generatedImageFields,
);

/** Keeps each ready image's bytes from the orphan sweep. */
export const generatedImageAttachmentLinksEntityRef = entityRef(
  "image_gen_images_attachments",
  attachmentLinkFields,
);
/** Keeps a request's attachment-kind references (uploads, files the tool read) alive. */
export const imageRequestAttachmentLinksEntityRef = entityRef(
  "image_gen_requests_attachments",
  attachmentLinkFields,
);
