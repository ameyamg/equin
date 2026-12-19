import { z } from "zod";
import {
  wholeList,
  wholeRecord,
} from "@plugins/packages/plugins/list-bound/core";
import { computeHash, type ConfigFileContent } from "../config-proxy";
import type { JsonValue } from "../types";
import type { FieldDecision, ListPlacement } from "./deep-merge";

/**
 * Which merge engine wrote a record: `mergeConfigDocument`'s deep merge
 * (phase 1 of `research/2026-11-24-global-config-auto-merge.md`). A later
 * engine names itself, so a record says what decided it.
 *
 * `deep-v3`: the same deep merge, its records chained (`merge-chain.ts`) —
 * part of the config generation id, so a new code version derives its own
 * generation and an older backend still draining never rewrites (and strips
 * the `merges` of) a chained record.
 *
 * `deep-v4`: list rows paired across the sides (`pairRows`), so a row one side
 * gave an `id` is still the row the other keys by `label` / `item`, and a
 * merge path names a row by the key every side carries — a path an older
 * backend's lookup by its own key would miss.
 *
 * `deep-v5`: every value the merge cannot decide is a provisional pick
 * (`picked`: the cause, the side in use, every side and the both value), so
 * a document always merges unless its result fails the schema. A record
 * written before it holds `yours-won` decisions, read as `picked`
 * (`parseMergeRecord`).
 */
export const MERGE_ENGINE = "deep-v5";

const documentSchema = wholeRecord(z.unknown(), {
  reason: "one config document's fields — its descriptor's declared schema",
});

const mergePathSchema = wholeList(z.string(), {
  reason: "one merge path — as deep as the document it points into",
});

/** One stored file, exactly as the merge found it — what Undo writes back. */
const storedFileSchema = z.object({
  content: z.unknown(),
  hash: z.string().nullable(),
});

const fieldDecisionSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("picked"),
    cause: z.enum(["both-changed", "delete-modify", "order", "unkeyed-list"]),
    path: mergePathSchema,
    inUse: z.enum(["yours", "theirs"]),
    base: z.unknown().optional(),
    yours: z.unknown().optional(),
    theirs: z.unknown().optional(),
    both: z.unknown().optional(),
  }),
  z.object({
    kind: z.literal("removed-dropped"),
    path: mergePathSchema,
    yours: z.unknown(),
    reason: z.string().optional(),
  }),
  z.object({
    kind: z.literal("removed-renamed"),
    path: mergePathSchema,
    to: mergePathSchema,
    yours: z.unknown(),
  }),
]);

const rowKeysSchema = wholeList(z.string(), {
  reason: "the row keys of one config list — its rows",
});

/** A list the merge placed the update's new rows in (`ListPlacement`). */
const listPlacementSchema = z.object({
  path: mergePathSchema,
  order: rowKeysSchema,
  movable: rowKeysSchema,
});
const placementListsSchema = wholeList(listPlacementSchema, {
  reason: "the lists of one config document holding new rows — its fields",
});

/**
 * What the placement job decided for one list:
 *
 * - `moved`: the model's order was accepted and written (`order`).
 * - `same`: the model kept the merge's order.
 * - `rejected`: the answer was no permutation that keeps your rows' order
 *   (`reason`; `answer`, when it was a list of strings) — the merge's order
 *   stands.
 * - `edited`: the list was changed since the merge; nothing was written.
 */
const placementResultSchema = z.object({
  path: mergePathSchema,
  verdict: z.enum(["moved", "same", "rejected", "edited"]),
  order: rowKeysSchema.optional(),
  answer: rowKeysSchema.optional(),
  reason: z.string().optional(),
});

/**
 * Why the placement job asked nothing (or nothing usable) and the merge's
 * order stands: no Claude account on this computer, the account at its usage
 * limit, the call failed, or the record moved on (undone, superseded, every
 * placed list edited since).
 */
export const PLACEMENT_SKIP_REASONS = [
  "no-claude-account",
  "usage-limit",
  "failed",
  "undone",
  "superseded",
  "edited",
] as const;
export type PlacementSkipReason = (typeof PLACEMENT_SKIP_REASONS)[number];

/**
 * The placement job's state on a record. `not-needed`: the merge placed no
 * new row among the user's. `pending`: it did (`lists`), and the job has not
 * decided yet. `decided`: the model answered (`model`), each list's result in
 * `results`. `skipped`: nothing was asked or the answer was unusable
 * (`reason`, `detail`) — the merge's order stands.
 */
const placementSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("not-needed") }),
  z.object({ status: z.literal("pending"), lists: placementListsSchema }),
  z.object({
    status: z.literal("decided"),
    lists: placementListsSchema,
    decidedAt: z.string(),
    model: z.string(),
    results: wholeList(placementResultSchema, {
      reason: "one per placed list of one config document",
    }),
  }),
  z.object({
    status: z.literal("skipped"),
    lists: placementListsSchema,
    decidedAt: z.string(),
    reason: z.enum(PLACEMENT_SKIP_REASONS),
    detail: z.string().optional(),
  }),
]);
export type MergePlacement = z.infer<typeof placementSchema>;

const decisionsSchema = wholeList(fieldDecisionSchema, {
  reason: "the notable choices of one document's merge — its fields",
});

/**
 * One automatic merge of a chain (`ConfigMergeRecord.merges`): when it ran,
 * the origins it went from and to, its own decisions, and `editedFields` —
 * the top-level fields the document was changed in between the merge before
 * it and this one (by the user, a migration…): empty for the first.
 */
const mergeLinkSchema = z.object({
  id: z.string(),
  mergedAt: z.string(),
  fromHash: z.string(),
  toHash: z.string(),
  decisions: decisionsSchema,
  editedFields: wholeList(z.string(), {
    reason: "a subset of one config document's field keys",
  }),
});
export type MergeLink = z.infer<typeof mergeLinkSchema>;
export type MergePlacementResult = z.infer<typeof placementResultSchema>;

/**
 * The record of the automatic merges of one document since a person last
 * validated it — `<name>.merge.jsonc` beside the document
 * (`ConfigDocumentFile` `"merge"`), one per document. Its `// @hash` header
 * is `toHash`.
 *
 * A merge over a document whose record nobody validated yet (no
 * `acknowledgedAt`, not undone, the override still anchored on its `toHash`)
 * CHAINS onto it (`chainMergeRecord`) instead of replacing it: the record keeps
 * the state the person last validated (`inputs.base` / `inputs.yours`, `undo`,
 * `fromHash`) and every merge's decisions since, and moves `inputs.theirs`,
 * `result`, `toHash`, `id` and `placement` to the latest merge. What validates
 * a document is in `continuesMergeChain`.
 *
 * - `inputs`: the documents the chain is between (base = the defaults and
 *   yours = the override as the person last validated them; theirs = the
 *   newest origin), and `result`, what the latest merge wrote.
 * - `merges`: every merge of the chain, oldest first, the latest last
 *   (`MergeLink`); absent on a record written before chains (one merge —
 *   `recordMerges`).
 * - `undo`: the override and ancestor (content and hash) before the chain's
 *   first merge — the last validated state. Undo
 *   writes them back, which makes the document a normal conflict again, and
 *   stamps `undoneAt`: the record stays as a tombstone, so the next boot does
 *   not merge the same update again (it would, the conflict being exactly its
 *   input). Refused once the origin moved past `toHash` (superseded) or the
 *   override no longer holds `result` (edited since).
 * - `decisions`: what the chain's merges chose on the user's behalf worth
 *   showing them, one per path, against the validated state
 *   (`chainDecisions`).
 * - `placement`: the placement job's state (`MergePlacement`) — the lists
 *   where the merge placed rows the update added, and what the job decided.
 * - `resolutions`: the developer review's per-field choices (Keep / Use mine /
 *   Use new default), in the order they were made; `result` already holds
 *   what a Use mine / Use new default wrote.
 * - `acknowledgedAt`: the user dismissed it. `notifiedAt`: the update
 *   notification has announced it (announced once).
 */
export const configMergeRecordSchema = z.object({
  version: z.literal(1),
  id: z.string(),
  mergedAt: z.string(),
  engine: z.string(),
  fromHash: z.string(),
  toHash: z.string(),
  inputs: z.object({
    base: documentSchema,
    yours: documentSchema,
    theirs: documentSchema,
  }),
  result: documentSchema,
  undo: z.object({
    override: storedFileSchema,
    ancestor: storedFileSchema,
  }),
  decisions: decisionsSchema,
  merges: wholeList(mergeLinkSchema, {
    reason:
      "the automatic merges of one config document since a person last validated it — one per update",
  }).optional(),
  placement: placementSchema,
  resolutions: wholeList(
    z.object({
      path: mergePathSchema,
      // keep: the merge's decision reviewed and kept; mine / new-default /
      // both: the value rewritten to the user's pre-merge one / the update's
      // / both changes combined (a pick's `both`).
      choice: z.enum(["keep", "mine", "new-default", "both"]),
      at: z.string(),
    }),
    { reason: "per-field resolutions of one document's merge — its fields" },
  ),
  acknowledgedAt: z.string().optional(),
  notifiedAt: z.string().optional(),
  undoneAt: z.string().optional(),
});
export type ConfigMergeRecord = z.infer<typeof configMergeRecordSchema>;

/**
 * A decision as an engine before `deep-v5` wrote it: both sides changed the
 * value and the user's was kept — a `picked` of cause `both-changed`, yours
 * in use.
 */
const legacyYoursWonSchema = z.object({
  kind: z.literal("yours-won"),
  path: mergePathSchema,
  base: z.unknown().optional(),
  yours: z.unknown().optional(),
  theirs: z.unknown().optional(),
});
const storedDecisionsSchema = wholeList(
  z.union([fieldDecisionSchema, legacyYoursWonSchema]),
  { reason: "the notable choices of one document's merge — its fields" },
);
/** A record as stored: any engine's decisions (`parseMergeRecord` reads them). */
const storedMergeRecordSchema = configMergeRecordSchema.extend({
  decisions: storedDecisionsSchema,
  merges: wholeList(
    mergeLinkSchema.extend({ decisions: storedDecisionsSchema }),
    {
      reason:
        "the automatic merges of one config document since a person last validated it — one per update",
    },
  ).optional(),
});
type StoredDecision = z.infer<typeof storedDecisionsSchema>[number];

function currentDecision(d: StoredDecision): RecordDecision {
  if (d.kind !== "yours-won") return d;
  return {
    kind: "picked",
    cause: "both-changed",
    path: d.path,
    inUse: "yours",
    base: d.base,
    yours: d.yours,
    theirs: d.theirs,
  };
}
type RecordDecision = ConfigMergeRecord["decisions"][number];

/** Parse a stored record, naming where it came from when it is not one. */
export function parseMergeRecord(
  content: JsonValue,
  where: string,
): ConfigMergeRecord {
  const parsed = storedMergeRecordSchema.safeParse(content);
  if (!parsed.success) {
    throw new Error(
      `[config-v2] ${where} is not a config merge record: ${parsed.error.message}`,
    );
  }
  const { decisions, merges, ...rest } = parsed.data;
  return {
    ...rest,
    decisions: decisions.map(currentDecision),
    ...(merges === undefined
      ? {}
      : {
          merges: merges.map((m) => ({
            ...m,
            decisions: m.decisions.map(currentDecision),
          })),
        }),
  };
}

/** The record of a merge that just decided everything, ready to be written. */
export function buildMergeRecord(input: {
  id: string;
  now: Date;
  fromHash: string;
  toHash: string;
  base: JsonValue;
  yours: JsonValue;
  theirs: JsonValue;
  result: Record<string, JsonValue>;
  decisions: readonly FieldDecision[];
  placements: readonly ListPlacement[];
  undo: {
    override: { content: JsonValue; hash: string | null };
    ancestor: { content: JsonValue; hash: string | null };
  };
}): ConfigMergeRecord {
  const asDoc = (v: JsonValue): Record<string, unknown> =>
    typeof v === "object" && v !== null && !Array.isArray(v) ? v : {};
  const decisions = input.decisions.map((d) =>
    d.kind === "removed-renamed"
      ? { ...d, path: [...d.path], to: [...d.to] }
      : { ...d, path: [...d.path] },
  );
  const mergedAt = input.now.toISOString();
  return {
    version: 1,
    id: input.id,
    mergedAt,
    engine: MERGE_ENGINE,
    fromHash: input.fromHash,
    toHash: input.toHash,
    inputs: {
      base: asDoc(input.base),
      yours: asDoc(input.yours),
      theirs: asDoc(input.theirs),
    },
    result: input.result,
    undo: input.undo,
    decisions,
    merges: [
      {
        id: input.id,
        mergedAt,
        fromHash: input.fromHash,
        toHash: input.toHash,
        decisions,
        editedFields: [],
      },
    ],
    placement:
      input.placements.length === 0
        ? { status: "not-needed" }
        : {
            status: "pending",
            lists: input.placements.map((l) => ({
              path: [...l.path],
              order: [...l.order],
              movable: [...l.movable],
            })),
          },
    resolutions: [],
  };
}

/**
 * Where a record stands against the document as it is now:
 *
 * - `undone` — the user undid it: a tombstone (see `undo`).
 * - `current` — the origin is still the one it merged onto and the override
 *   still holds what it wrote: Undo puts the pre-merge state back.
 * - `superseded` — the origin moved past `toHash` (a later update): the record
 *   describes a state that no longer exists, and Undo is refused.
 * - `edited` — the user changed the document since (or removed it), after
 *   the latest merge or between two merges of the chain (`MergeLink`
 *   `editedFields`): Undo would throw their change away, so it is refused.
 */
export type MergeRecordStatus = "current" | "superseded" | "edited" | "undone";

export function mergeRecordStatus(
  record: ConfigMergeRecord,
  origin: ConfigFileContent | null,
  override: ConfigFileContent | null,
): MergeRecordStatus {
  if (record.undoneAt !== undefined) return "undone";
  if (origin === null || computeHash(origin.content) !== record.toHash)
    return "superseded";
  if (
    override === null ||
    override.hash !== record.toHash ||
    JSON.stringify(override.content) !== JSON.stringify(record.result)
  )
    return "edited";
  if (recordMerges(record).some((m) => m.editedFields.length > 0))
    return "edited";
  return "current";
}

/** A record's merges, oldest first (one for a record written before chains). */
export function recordMerges(record: ConfigMergeRecord): MergeLink[] {
  return (
    record.merges ?? [
      {
        id: record.id,
        mergedAt: record.mergedAt,
        fromHash: record.fromHash,
        toHash: record.toHash,
        decisions: record.decisions,
        editedFields: [],
      },
    ]
  );
}
