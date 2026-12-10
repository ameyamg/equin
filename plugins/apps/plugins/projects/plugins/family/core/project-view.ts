import { z } from "zod";
import { liveValue } from "@plugins/network/plugins/live/core";

/**
 * The `app` block of a project's `.equin/project.json`: how the project's
 * app is branded and where its web export is. Every registered project is an
 * app whether or not it declares one — the block only brands it and names
 * what Play opens.
 *
 * - `name` — the app's name (default: the project's registered name);
 * - `icon` — a Material Symbols name (`stadia_controller` or
 *   `stadia-controller`); one the installed sets do not draw falls back to
 *   the default glyph, said so on the overview;
 * - `dir` — the web export's folder, relative to the repository root (the
 *   one Play serves; a flat folder holding `index.html`);
 * - `build` — the name of the project command that produces it.
 *
 * Read on its own from the manifest (the other keys — `check`, `commands` —
 * are the project runner's), so this block's schema is the one source here.
 */
export const ProjectAppManifestSchema = z.object({
  name: z.string().min(1).optional(),
  icon: z.string().min(1).optional(),
  dir: z
    .string()
    .min(1)
    .refine(
      // Every segment a plain name: never the repository's root (".") or a
      // hidden folder (.git, .equin), whose files Play would serve.
      (d) =>
        d.split("/").every((seg) => seg.length > 0 && !seg.startsWith(".")),
      "app.dir is a folder inside the repository: relative, each segment a plain name (no ., .., hidden folders or empty segments)",
    ),
  build: z.string().min(1).optional(),
});
export type ProjectAppManifest = z.infer<typeof ProjectAppManifestSchema>;

/** What a project's manifest says about its app, as read now. */
export const ProjectManifestReadSchema = z.discriminatedUnion("kind", [
  /** The manifest declares an `app` block. */
  z.object({ kind: z.literal("app"), app: ProjectAppManifestSchema }),
  /** The manifest exists and declares no `app`. */
  z.object({ kind: z.literal("no-app") }),
  /** No `.equin/project.json`. */
  z.object({ kind: z.literal("missing") }),
  /** The manifest (or its `app` block) does not parse: why. */
  z.object({ kind: z.literal("invalid"), reason: z.string() }),
]);
export type ProjectManifestRead = z.infer<typeof ProjectManifestReadSchema>;

/** One project, as its app shows it. */
export const ProjectViewSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("project"),
    id: z.string(),
    name: z.string(),
    /** The repository's own checkout (on main). */
    path: z.string(),
    manifest: ProjectManifestReadSchema,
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
 * repository, what its manifest declares and whether its web export is
 * built. Notified when the projects config changes and when the manifest or
 * the export's `index.html` changes on disk.
 */
export const projectView = liveValue("projects.project", {
  schema: ProjectViewSchema,
  params: ["project"],
  needsMachine: { feature: "Projects" },
});
