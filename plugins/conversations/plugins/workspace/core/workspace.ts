import { z } from "zod";
import { symbol, type SymbolRef } from "@plugins/ui/plugins/icons/core";

// Where a conversation runs. A closed set, so plain data both runtimes read
// (the open set is a scratch workspace's *profile*, contributed by feature
// plugins). Design: research/2026-10-13-global-agent-workspaces-and-sonata-transcription.md.

export const WorkspaceKindSchema = z.enum(["worktree", "scratch", "repo"]);
export type WorkspaceKind = z.infer<typeof WorkspaceKindSchema>;

/**
 * What a workspace offers the agent and the surfaces around it:
 *
 * - `git` — a git checkout of some repository with a `main` (equin's or a
 *   registered project's, as `repository` says): review, commits graph,
 *   edited files, the explorer. Held exactly when `repository !== null`.
 * - `equin-source` — the checkout is equin's own source: its plugin tree and
 *   its push ledger (plugin-changes, pushes).
 * - `db-fork`, `build` — equin's forked database and `./equin build`.
 */
export const WorkspaceCapabilitySchema = z.enum([
  "git",
  "equin-source",
  "db-fork",
  "build",
]);
export type WorkspaceCapability = z.infer<typeof WorkspaceCapabilitySchema>;

/**
 * How finished work leaves a workspace — what an agent is told to do with it
 * (push-and-exit's Mandate lines pick their wording by it):
 *
 * - `equin-push` — `./equin push` lands this repo's branch on main;
 * - `land-tool` — the `land` MCP tool fast-forwards an external
 *   repository's main;
 * - `delivery` — nothing to push: the work is the delivery the workspace's
 *   own tools record (a scratch profile's).
 */
export const WorkspaceLandingSchema = z.enum([
  "equin-push",
  "land-tool",
  "delivery",
]);
export type WorkspaceLanding = z.infer<typeof WorkspaceLandingSchema>;

/**
 * Which git repository a workspace is a checkout of — what its git surfaces
 * (review, commits graph, attempt-work) read `main` from. Non-null exactly
 * when the kind has the `git` capability:
 *
 * - `equin` — this repository: every equin worktree shares its one object
 *   store, so a sha resolves from it even after the checkout is reaped;
 * - `project` — the registered project the spec names (`{kind: "repo",
 *   project}`): a worktree of that repository, sharing ITS object store;
 * - `null` — not a git checkout (a scratch dir).
 */
export type WorkspaceRepository = "equin" | "project" | null;

export const WORKSPACE_KINDS: Record<
  WorkspaceKind,
  {
    label: string;
    description: string;
    /** The glyph of a workspace of this kind, wherever one is listed or picked. */
    icon: SymbolRef;
    capabilities: readonly WorkspaceCapability[];
    /** How finished work leaves it (see {@link WorkspaceLandingSchema}). */
    lands: WorkspaceLanding;
    /**
     * Whether a task's STATED workspace of this kind is where its subtasks
     * run too unless they state their own (resolved nearest-wins up the task
     * tree): a place the whole tree works in. True for a repo and for an
     * explicit worktree (the opt-out from an ancestor's repo — it stops the
     * walk, so a grandchild stays out too); false only for a scratch dir,
     * whose profile is one job's, so the walk skips it. A task stating
     * nothing up its chain runs in the default worktree.
     */
    followsSubtasks: boolean;
    /**
     * Which git repository a workspace of this kind is a checkout of (see
     * {@link WorkspaceRepository}) — what a git read of it (a sha, a diff, a
     * file as of a ref) is answered from.
     */
    repository: WorkspaceRepository;
  }
> = {
  worktree: {
    label: "Worktree",
    description:
      "A git checkout of this repo, with its own forked database and deploy.",
    icon: symbol("call-split"),
    capabilities: ["git", "equin-source", "db-fork", "build"],
    lands: "equin-push",
    followsSubtasks: true,
    repository: "equin",
  },
  scratch: {
    label: "Scratch",
    description: "A plain directory holding only what its profile provides.",
    icon: symbol("folder"),
    capabilities: [],
    lands: "delivery",
    followsSubtasks: false,
    repository: null,
  },
  repo: {
    label: "Repository",
    description:
      "A git worktree of a registered external repository (not equin): its own CLAUDE.md, no DB fork, no equin build. Work lands with the land tool.",
    icon: symbol("folder-code"),
    // A git checkout of the project's repository (review, commits graph and
    // edited files read ITS main), none of equin's own.
    capabilities: ["git"],
    lands: "land-tool",
    followsSubtasks: true,
    repository: "project",
  },
};

/** Every capability, in display order, with its human label. */
export const WORKSPACE_CAPABILITIES: readonly {
  id: WorkspaceCapability;
  label: string;
}[] = [
  { id: "git", label: "git" },
  { id: "equin-source", label: "equin source" },
  { id: "db-fork", label: "DB fork" },
  { id: "build", label: "build" },
];

/**
 * The workspace an attempt runs in, as stored on the attempt row. Every
 * conversation of the attempt shares it.
 */
export const WorkspaceSpecSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("worktree") }),
  z.object({
    kind: z.literal("scratch"),
    // A scratch profile id (`defineScratchProfile`, workspace/server).
    profile: z.string().min(1),
    // The launch's input, validated by the profile's `inputSchema` when the
    // attempt is created and stored as parsed.
    input: z.unknown(),
  }),
  z.object({
    kind: z.literal("repo"),
    // A registered project id (`projectsConfig`, ./projects.ts).
    project: z.string().min(1),
  }),
]);
export type WorkspaceSpec = z.infer<typeof WorkspaceSpecSchema>;

/** Whether a workspace of `kind` offers `capability`. */
export function hasCapability(
  kind: WorkspaceKind,
  capability: WorkspaceCapability,
): boolean {
  return WORKSPACE_KINDS[kind].capabilities.includes(capability);
}

/**
 * Why a workspace of `kind` cannot serve a read that needs `capability` — or
 * `null` when it can. A per-attempt read reachable for any workspace (a file
 * link names any checkout) answers this reason as its typed unresolved state,
 * so a missing capability is a state the surface renders, never a thrown 500.
 */
export function missingCapability(
  kind: WorkspaceKind,
  capability: WorkspaceCapability,
): string | null {
  if (hasCapability(kind, capability)) return null;
  const label =
    WORKSPACE_CAPABILITIES.find((c) => c.id === capability)?.label ??
    capability;
  return `not available in a ${WORKSPACE_KINDS[kind].label.toLowerCase()} workspace (no ${label})`;
}

/** Whether a workspace of `kind` offers every one of `required`. */
export function satisfiesCapabilities(
  kind: WorkspaceKind,
  required: readonly WorkspaceCapability[],
): boolean {
  return required.every((c) => hasCapability(kind, c));
}

/** The workspace an attempt runs in unless its launch names another. */
export const DEFAULT_WORKSPACE: WorkspaceSpec = { kind: "worktree" };

/** What a surface knows of an attempt's workspace kind. */
export type WorkspaceKindState =
  { known: true; kind: WorkspaceKind } | { known: false };

/**
 * Whether a contribution that `requires` these capabilities shows for the
 * workspace. A contribution requiring nothing always shows; one requiring
 * anything waits until the kind is known, so a git surface never flashes on a
 * scratch conversation.
 */
export function workspaceAllows(
  state: WorkspaceKindState,
  requires: readonly WorkspaceCapability[],
): boolean {
  if (requires.length === 0) return true;
  return state.known && satisfiesCapabilities(state.kind, requires);
}
