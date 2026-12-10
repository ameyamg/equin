import { z } from "zod";
import { liveValue } from "@plugins/network/plugins/live/core";
import { ProjectAppManifestSchema } from "@plugins/conversations/plugins/workspace/plugins/repo/plugins/project-runs/core";

/** One declared command, as the project's page lists it. */
export const ProjectCommandViewSchema = z.object({
  name: z.string(),
  /** Its argv, joined (`commandLine`, project-runs core). */
  line: z.string(),
  units: z.number().int(),
  timeoutMinutes: z.number().int(),
});
export type ProjectCommandView = z.infer<typeof ProjectCommandViewSchema>;

/**
 * What a project's manifest (`.equin/project.json`, read and parsed by the
 * project runner — one schema, project-runs core) declares, as read now.
 */
export const ProjectManifestReadSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("ok"),
    /** Every declared command, in the file's order. */
    commands: z.array(ProjectCommandViewSchema).max(64),
    /** The `app` block; null when the manifest declares none. */
    app: ProjectAppManifestSchema.nullable(),
  }),
  /** No `.equin/project.json`. */
  z.object({ kind: z.literal("missing") }),
  /** The manifest does not parse (or cannot be read): why. */
  z.object({ kind: z.literal("invalid"), reason: z.string() }),
]);
export type ProjectManifestRead = z.infer<typeof ProjectManifestReadSchema>;

/** The tip of the repository's `main`, as read now. */
export const ProjectMainHeadSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("ok"),
    sha: z.string(),
    subject: z.string(),
    /** The commit's committer date, ISO. */
    committedAt: z.string(),
  }),
  /** git could not read it (no `main`, not a repository any more): why. */
  z.object({ kind: z.literal("unreadable"), reason: z.string() }),
]);
export type ProjectMainHead = z.infer<typeof ProjectMainHeadSchema>;

/** One project, as its app shows it. */
export const ProjectViewSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("project"),
    id: z.string(),
    name: z.string(),
    /** The repository's own checkout (on main). */
    path: z.string(),
    manifest: ProjectManifestReadSchema,
    /** The tip of its `main`. */
    main: ProjectMainHeadSchema,
    /** The manifest names an icon the installed sets do not draw. */
    unknownIcon: z.string().optional(),
    /** The web export: whether its `index.html` is there now. */
    play: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("ready"), dir: z.string() }),
      z.object({ kind: z.literal("not-built"), dir: z.string() }),
      z.object({ kind: z.literal("no-app") }),
    ]),
  }),
  /** No project of that id is registered (removed, or a typed URL). */
  z.object({ kind: z.literal("not-registered") }),
]);
export type ProjectView = z.infer<typeof ProjectViewSchema>;

/**
 * One project as its app shows it (push, a value per project id): its
 * repository, what its manifest declares, whether its web export is
 * built, and the tip of its `main`. Notified when the projects config changes
 * and when the manifest, the export's `index.html` or `main`'s ref changes on
 * disk.
 */
export const projectView = liveValue("projects.project", {
  schema: ProjectViewSchema,
  params: ["project"],
  needsMachine: { feature: "Projects" },
});
