import { z } from "zod";
import { liveValue } from "@plugins/network/plugins/live/core";
import type { SymbolRef } from "@plugins/ui/plugins/icons/core";
import {
  cappedList,
  wholeList,
} from "@plugins/packages/plugins/list-bound/core";
import {
  WorkspaceCapabilitySchema,
  WorkspaceKindSchema,
  WorkspaceSpecSchema,
  type WorkspaceSpec,
} from "./workspace";

/**
 * The one identity of a workspace choice, from the spec a task stores: the
 * kind, plus what tells two choices of that kind apart (a scratch profile, a
 * registered project). Input is not part of it — a stored scratch spec
 * carries its profile's parsed defaults, the catalog's `{}`. Every list of
 * choices (the pill's menu, the task detail's select) keys by it, and a
 * stored spec finds its choice by it.
 */
export function choiceKeyOf(spec: WorkspaceSpec): string {
  switch (spec.kind) {
    case "worktree":
      return "worktree";
    case "scratch":
      return `scratch:${spec.profile}`;
    case "repo":
      return `repo:${spec.project}`;
  }
}

// The icon crosses the wire as the `SymbolRef` the server authored with
// `symbol("…")` — a tsc-checked literal the icon manifest collected. The check
// here is the shape; the name was checked where it was written.
const SymbolRefSchema: z.ZodType<SymbolRef> = z.custom<SymbolRef>(
  (v) =>
    typeof v === "object" &&
    v !== null &&
    (v as { kind?: unknown }).kind === "symbol" &&
    typeof (v as { name?: unknown }).name === "string",
  "expected a symbol icon ref",
);

/**
 * One workspace a task can be launched in: the worktree, one registered
 * scratch profile (a scratch launch needs a profile, so the profile IS the
 * choice), or one registered project (`projectsConfig`). Built server-side
 * from the kind and profile registries and the projects config, so a reader
 * never names a profile or a project.
 */
export const WorkspaceChoiceSchema = z.object({
  /** `choiceKeyOf(spec)` — what a list of choices keys by. */
  key: z.string(),
  /** What a task stores to launch here (scratch input: `{}`). */
  spec: WorkspaceSpecSchema,
  kind: WorkspaceKindSchema,
  label: z.string(),
  description: z.string(),
  /** Its glyph wherever it is listed or picked (the pill's trigger, its menu row). */
  icon: SymbolRefSchema,
  capabilities: cappedList(WorkspaceCapabilitySchema, {
    max: WorkspaceCapabilitySchema.options.length,
  }),
  profile: z
    .object({
      id: z.string(),
      /** The plugin that registered the profile (null outside the register phase). */
      owner: z.string().nullable(),
      mcpToolCount: z.number(),
    })
    .optional(),
  /** A repo choice's repository: the folder registered for it. */
  project: z.object({ path: z.string() }).optional(),
  /**
   * Why a bare task cannot launch here — a profile whose input has no
   * defaults is started from its own app, which supplies the input.
   */
  unavailable: z.string().optional(),
});
export type WorkspaceChoice = z.infer<typeof WorkspaceChoiceSchema>;

/**
 * Every workspace a task can name, worktree first, then the scratch profiles,
 * then the registered projects. Notified whenever the projects config changes
 * (a repository added from the Workspace pill or edited in Settings); the
 * kinds and profiles are fixed at boot.
 */
export const workspaceCatalog = liveValue("workspace.catalog", {
  schema: wholeList(WorkspaceChoiceSchema, {
    reason:
      "the worktree, one entry per registered scratch profile (fixed at boot) and one per registered repository (added one by one by the user) — a handful",
  }),
  preload: "boot-and-keep",
});
