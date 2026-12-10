import type { FieldsRecord } from "@plugins/fields/core";
import { nullable } from "@plugins/fields/core";
import {
  textField,
  enumTextField,
  parsedTextField,
} from "@plugins/fields/plugins/text/plugins/config/core";
import { boolField } from "@plugins/fields/plugins/bool/plugins/config/core";
import { dateField } from "@plugins/fields/plugins/date/plugins/config/core";
import { rankField } from "@plugins/fields/plugins/rank/plugins/config/core";
import { jsonField } from "@plugins/fields/plugins/json/plugins/config/core";
import {
  FALLBACK_MODEL,
  StoredModelSchema,
} from "@plugins/conversations/plugins/model-provider/core";
import {
  DEFAULT_WORKSPACE,
  WorkspaceSpecSchema,
  type WorkspaceSpec,
} from "@plugins/conversations/plugins/workspace/core";
import {
  ConversationStatusSchema,
  ConversationWorkingOnSchema,
} from "../conversation-status";
import { TASK_AUTHOR_KINDS, TASK_AUTHOR_KIND_OPTIONS } from "../task-author";
import {
  CONVERSATION_LAUNCH_CAUSES,
  CONVERSATION_LAUNCH_CAUSE_OPTIONS,
} from "../launch-cause";

// Web-safe field records for the tasks / attempts / task_dependencies / pushes /
// conversations FK cluster. One `FieldsRecord` per table, keyed by JS prop name
// IN COLUMN ORDER (matching `server/internal/tables.ts`). `defineEntity` (server
// only) derives the physical pgTable from these; `core/internal/schema.ts`
// derives the public wire schemas from the SAME records via `fieldsToZodObject`.
//
// Living in `core/` keeps these off the server-only `defineEntity` path so the
// browser can evaluate the public schemas without dragging in
// `drizzle-orm/pg-core` / the `fields.storage` server registry.
//
// Nullability rides on the field schema (`nullable(...)` ⇒ no `.notNull()`); DB
// defaults and FKs are DDL-only and declared in the entity meta, not here.

export const taskFields = {
  id: textField(),
  // Display-only organization hierarchy (a "folder"). NOT a dependency.
  // Labelled: the tasks tree (`taskWindow`) lists it — a tree's parent is a
  // filterable field.
  folderId: nullable(textField({ label: "Folder" })),
  groupId: nullable(textField()),
  // Monotone dependency-tree membership label (union-find representative =
  // min(id) over the cluster). A new task is its own singleton (`clusterId =
  // id`, written on insert); grows on edge creation, NEVER shrinks on edge
  // removal — that is the point. Total, so every task names its scope: the
  // cluster-scoped read (`taskClusterRows`) is one tuple per label.
  clusterId: textField(),
  // Labels and the title flag are what every task list shows (the fields
  // spelling: `liveCollection({ from: tasksEntityRef, pick })`).
  title: textField({ label: "Title", primary: true, textOrder: "reading" }),
  // Whether `title` is a machine-generated label rather than human-authored.
  titleAuto: boolField(),
  description: nullable(textField()),
  // Who decided the task should exist (`../task-author.ts`): every task
  // list's "Created by" field. An agent author names its conversation in
  // `authorConversationId` (the CHECK `tasks_author_agent_has_conversation`
  // ties the two).
  authorKind: enumTextField(TASK_AUTHOR_KINDS, {
    label: "Created by",
    options: TASK_AUTHOR_KIND_OPTIONS,
  }),
  authorConversationId: nullable(textField({ label: "Author" })),
  // The plugin id of the surface that filed the task (Wish, the task list,
  // `add_task`, triage, an automation, …). Null only for tasks filed before
  // it was recorded.
  filedFrom: nullable(textField({ label: "Filed from" })),
  droppedAt: nullable(dateField()),
  heldAt: nullable(dateField()),
  rank: rankField(),
  createdAt: dateField(),
  updatedAt: dateField({ label: "Updated" }),
} satisfies FieldsRecord;

export const attemptFields = {
  id: textField(),
  taskId: textField(),
  // The attempt's workspace directory — `<root of its kind>/<id>`. Named for
  // the worktree, the first kind; every kind honours the same shape.
  worktreePath: textField(),
  createdAt: dateField(),
  updatedAt: dateField(),
  // Where the attempt's conversations run (conversations/workspace). Rows
  // written before the column existed are worktrees (the DB default).
  workspace: jsonField<WorkspaceSpec>({
    schema: WorkspaceSpecSchema,
    default: DEFAULT_WORKSPACE,
  }),
  // The workspace's files do not exist yet: `worktreePath` is written with the
  // attempt, at launch, but the spawn creates the directory later
  // (`markAttemptFilesReady`, at its `filesReady`). A reader of the checkout
  // reads none while this is set — "not there yet", not "gone" — and the flip
  // re-runs every follower (research/2026-12-09-global-attempt-files-ready.md).
  // `false` for every attempt that predates the column.
  filesPending: boolField(),
} satisfies FieldsRecord;

export const taskDependencyFields = {
  taskId: textField(),
  dependsOnTaskId: textField(),
  createdAt: dateField(),
} satisfies FieldsRecord;

export const pushFields = {
  id: textField(),
  attemptId: textField({ label: "Attempt" }),
  // Soft attribution to the conversation that ran the push (no FK).
  conversationId: nullable(textField()),
  sha: textField(),
  pushId: textField(),
  message: textField(),
  createdAt: dateField(),
} satisfies FieldsRecord;

// Why an attempt recorded a delivery instead of a push. `scratch`: a workspace
// with no git handed its work over — its landed fact, permanent. `landed`: a
// workspace on an external repo (`repo`) fast-forwarded that repo's `main`
// with the attempt's work (the `land` tool) — permanent, its commit in `sha`.
// `nothing-to-land`: the agent closed its run as finished (exit_clean) with a
// measured `none` git standing — finished non-code work, which lasts only until
// a new run begins on the task (the tasks.finished-run trigger deletes it).
export const DELIVERY_BASES = ["scratch", "landed", "nothing-to-land"] as const;
export type DeliveryBasis = (typeof DELIVERY_BASES)[number];

/**
 * The bases that are landed work — an attempt's "landed" fact where it has no
 * equin push. The one list every reader of "did it deliver" filters by
 * (`hasAttemptDelivery`, attempt-work's `attemptFactsFrom`), so a new landed
 * basis cannot be counted by one and missed by another.
 */
export const LANDED_DELIVERY_BASES = [
  "scratch",
  "landed",
] as const satisfies readonly DeliveryBasis[];

/**
 * When a delivery of each basis completes its attempt — a property every basis
 * must declare (the record is total over `DeliveryBasis`, so a new basis does
 * not compile until it chooses):
 *
 * - `idle`: as soon as no agent is WORKING on the attempt, its conversation
 *   open or not. A scratch hand-over (a thread agent ends its turn instead of
 *   closing; a follow-up turn reads in progress only while it runs) and a
 *   finished run (recorded as its conversation closes).
 * - `ended`: only once no conversation of the attempt is live, like an equin
 *   push — the agent can deliver again. A repo workspace's `land` is a push to
 *   another repository: its agent may land again, so its task stays in
 *   progress between turns (task-1796903491: an `idle` land flipped a repo
 *   supervisor's task done ↔ in_progress on every turn).
 *
 * Read by `attempt_push_agg` (rollup-spec.ts), whose `completes_when_idle`
 * column is what `attemptDerived` reads.
 */
export const DELIVERY_COMPLETES_WHEN = {
  scratch: "idle",
  landed: "ended",
  "nothing-to-land": "idle",
} as const satisfies Record<DeliveryBasis, "idle" | "ended">;

/** The bases whose delivery completes its attempt once no agent is working. */
export const IDLE_COMPLETING_DELIVERY_BASES: readonly DeliveryBasis[] =
  DELIVERY_BASES.filter((b) => DELIVERY_COMPLETES_WHEN[b] === "idle");

/** Whether a delivery of `basis` is landed work (see {@link LANDED_DELIVERY_BASES}). */
export function isLandedDeliveryBasis(basis: string): boolean {
  return (LANDED_DELIVERY_BASES as readonly string[]).includes(basis);
}

// An attempt's DELIVERY that is not a push (see `DELIVERY_BASES`). One row per attempt
// (the first delivery's instant; a later one replaces the summary). With the
// pushes it is the "landed" fact `attempts_v` reads (rollup-spec.ts) — a fact,
// never a claimed status (I6).
export const attemptDeliveryFields = {
  attemptId: textField(),
  // Soft attribution to the conversation that delivered (no FK), like pushes.
  conversationId: textField(),
  summary: textField(),
  basis: enumTextField(DELIVERY_BASES),
  // The commit a `landed` delivery fast-forwarded its repo's main to; null
  // for every other basis.
  sha: nullable(textField()),
  deliveredAt: dateField(),
} satisfies FieldsRecord;

export const conversationFields = {
  id: textField(),
  attemptId: textField(),
  // Labels, the title flag and each enum's options are what every list of
  // conversations shows (the fields spelling: `liveCollection({ from, pick })`).
  title: nullable(textField({ label: "Title", primary: true })),
  // Whether the user named the conversation by hand (conversations/rename).
  // Such a title is never replaced by its task's generated one, and a list
  // that names rows by their task names this row by its own title.
  titleByUser: boolField(),
  // Narrowed text columns: the DDL stays plain `text`, and the field's own
  // schema is what decodes it (the `text` storage arm), so the union in the
  // value type is derived rather than asserted.
  status: enumTextField(ConversationStatusSchema.options, {
    label: "Status",
    options: {
      starting: { label: "Starting" },
      working: { label: "Working" },
      waiting: { label: "Waiting" },
      gone: { label: "Gone" },
      done: { label: "Done" },
    },
  }),
  runtime: textField({ label: "Runtime" }),
  // The concrete version the conversation RAN — never a family: a model choice
  // ("opus") is resolved at spawn, before this row is written.
  //
  // TOLERANT on purpose, unlike its siblings. Model ids get renamed and rows
  // outlive the rename. A strict decoder here would throw on reading such a
  // row; `StoredModelSchema` normalizes it and fires the deduped corruption
  // report — the same guard the
  // live-state resource already carried, moved down to the column so it reaches
  // the server-side readers too.
  //
  // The baseline's default version (`FALLBACK_MODEL`) is the wire/backfill default, where the tuple form
  // silently gave `"fable-5-1"` — the first entry of the enum, i.e. tuple order
  // rather than anyone's decision. Nothing observable changes: the column is
  // notNull with no DB default (every insert passes the resolved version), so
  // every row carries a model and the wire schema's `.default()` never fires. The general factory just makes the value
  // something someone had to choose.
  //
  // Its options are the live model catalog's (a list reads them through the
  // conversations entity's presentation), never a static set.
  model: parsedTextField(StoredModelSchema, {
    label: "Model",
    default: FALLBACK_MODEL,
  }),
  kind: enumTextField(["user", "agent", "system"] as const, {
    label: "Kind",
    options: {
      user: { label: "User" },
      agent: { label: "Agent" },
      system: { label: "System" },
    },
  }),
  claudeSessionId: nullable(textField()),
  waitingFor: nullable(textField()),
  workingOn: nullable(enumTextField(ConversationWorkingOnSchema.options)),
  // Set by the status reconciler while it cannot check `status` against the
  // agent's own head (the backend has not applied the agent's latest events,
  // or the runtime did not answer): `status` is then the last KNOWN one, and
  // readers render "Unknown" instead of claiming it. Cleared on the next
  // reconcile that could check.
  statusUnverifiedSince: nullable(dateField()),
  // When `status` last took the value it has now, stamped by the database in
  // the same write that changes it (`statusWrite` in tasks-core's mutations) —
  // so a reader can say how long the agent has been working, or waiting, from
  // its first look, whoever was watching when the status moved. Null on a row
  // whose status has not changed since the column was added.
  statusSince: nullable(dateField()),
  // Why it was launched now, and the plugin that launched it (for an
  // auto-start launch, the one that armed the task). `launchedFrom` is null
  // only on rows launched before it was tracked. See ../launch-cause.ts.
  launchCause: enumTextField(CONVERSATION_LAUNCH_CAUSES, {
    label: "Launched",
    options: CONVERSATION_LAUNCH_CAUSE_OPTIONS,
  }),
  launchedFrom: nullable(textField({ label: "Launched from" })),
  createdAt: dateField({ label: "Created" }),
  // Last activity. Sortable in the lists: it is DERIVED (a DB trigger) and
  // moves only on a title / model edit and the working ⇄ reply status
  // transitions — never on the status reconciler's `waitingFor` /
  // `lastViewedAt` writes — so a live window ordered by it re-sorts on real
  // activity only.
  updatedAt: dateField({ label: "Updated" }),
  endedAt: nullable(dateField({ label: "Ended" })),
  closeRequested: boolField(),
  // Hibernation lifecycle (orthogonal to `status`).
  hibernatedAt: nullable(dateField()),
  // Set while a hibernation resume brings the agent process back up: the row
  // keeps the status the user saw (`waiting`) instead of passing through
  // `starting`, and this is what the turn ledger holds sent turns on until
  // the process answers. Cleared by the status reconciler once the runtime
  // reports the session live (or the process never came up).
  resumingSince: nullable(dateField()),
  lastViewedAt: nullable(dateField()),
  // The mandate this conversation works under IN PLACE of its task's
  // (`tasks/orchestration/mandate`'s `conversationMandate`). NULL = its task's
  // — the conversation that runs the task. A conversation opened beside it in
  // the same attempt (a side chat) states `interactive`, so it is a plain
  // conversation, never a second supervisor; a fork copies its source's.
  // Stated once, at insert (conversations' `prepareConversation`).
  // Plain text: an id, parsed (MandateIdSchema) where it is resolved.
  mandateRef: nullable(textField()),
} satisfies FieldsRecord;
