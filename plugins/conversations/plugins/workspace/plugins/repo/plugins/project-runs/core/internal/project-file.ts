import { z } from "zod";

/**
 * Where a repository declares what equin runs for it — versioned with the
 * code, so a change to a command lands (and is reviewed) like any other.
 */
export const PROJECT_FILE = ".equin/project.json";

/** The most host CPU units one command may ask for. */
export const PROJECT_COMMAND_MAX_UNITS = 4;

/** How long a command may run when its declaration names no bound. */
export const PROJECT_COMMAND_DEFAULT_TIMEOUT_MINUTES = 20;

/**
 * A command's name: what `land` (`check`), an agent's `run_project_command`
 * and the run records call it.
 */
export const ProjectCommandNameSchema = z
  .string()
  .regex(
    /^[a-z0-9]+(-[a-z0-9]+)*$/,
    "A command name is lowercase letters, digits and single dashes (e.g. check, export-web)",
  );

/** An argv: the executable (a path from the checkout's root, or a name on PATH) then its arguments. */
const ArgvSchema = z.array(z.string().min(1)).min(1).max(64);

/**
 * One command, as declared. Language-neutral: equin execs `argv` directly —
 * no shell between, no quoting. A bare string is shorthand for a one-element
 * argv (a path, never a shell line).
 */
const ProjectCommandDeclSchema = z.union([
  z.string().min(1),
  ArgvSchema,
  z.object({
    argv: ArgvSchema,
    /** Host CPU units the command fans out over (`withHostGrant`'s `max`). */
    units: z.number().int().min(1).max(PROJECT_COMMAND_MAX_UNITS).optional(),
    /** Killed past this, and the run reads `timed-out`. */
    timeoutMinutes: z.number().int().min(1).max(180).optional(),
  }),
]);

/** One command, normalized: what a run executes. */
export interface ProjectCommand {
  argv: readonly string[];
  units: number;
  timeoutMinutes: number;
}

function normalizeCommand(
  decl: z.infer<typeof ProjectCommandDeclSchema>,
): ProjectCommand {
  if (typeof decl === "string")
    return {
      argv: [decl],
      units: 1,
      timeoutMinutes: PROJECT_COMMAND_DEFAULT_TIMEOUT_MINUTES,
    };
  if (Array.isArray(decl))
    return {
      argv: decl,
      units: 1,
      timeoutMinutes: PROJECT_COMMAND_DEFAULT_TIMEOUT_MINUTES,
    };
  return {
    argv: decl.argv,
    units: decl.units ?? 1,
    timeoutMinutes:
      decl.timeoutMinutes ?? PROJECT_COMMAND_DEFAULT_TIMEOUT_MINUTES,
  };
}

/**
 * The `app` block: the project as an app in equin (its own app in the rail,
 * Home and Isle — `apps/projects`). Every registered project is an app
 * whether or not it declares one; the block only brands it and names what
 * Play opens and what builds it.
 *
 * - `name` — the app's name (default: the project's registered name);
 * - `icon` — a Material Symbols name (`stadia_controller` or
 *   `stadia-controller`); one the installed sets do not draw falls back to
 *   the default glyph, said so on the project's page;
 * - `dir` — the web export's folder, relative to the repository root (the
 *   one Play serves; a flat folder holding `index.html`);
 * - `build` — the NAME of the declared command (`commands.<build>`) that
 *   produces it: the project's Build button runs it through the runner like
 *   any other command (granted, recorded), never a path of its own.
 */
export const ProjectAppManifestSchema = z.strictObject({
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
  build: ProjectCommandNameSchema.optional(),
});
export type ProjectAppManifest = z.infer<typeof ProjectAppManifestSchema>;

/**
 * Manifest v2: `commands` maps a name to an argv, a bare path, or
 * `{ argv, units?, timeoutMinutes? }` — `check` is the one `land` runs — and
 * `app` makes the project an app ({@link ProjectAppManifestSchema}). Both
 * optional: a repository may declare only an app, or only commands. Other
 * top-level keys (a `$schema`) are allowed and ignored — except a v1
 * `check` beside v2 keys, which would otherwise be dropped in silence.
 */
const ProjectFileV2Schema = z
  .object({
    commands: z
      .record(ProjectCommandNameSchema, ProjectCommandDeclSchema)
      .optional(),
    app: ProjectAppManifestSchema.optional(),
    check: z
      .never({
        error:
          'a top-level "check" is the v1 form, which holds nothing else: with any other key, declare it as commands.check',
      })
      .optional(),
  })
  .superRefine((file, ctx) => {
    const build = file.app?.build;
    if (build !== undefined && file.commands?.[build] === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["app", "build"],
        message: `app.build names a command: "${build}" is not declared under "commands"`,
      });
    }
  });

/**
 * Manifest v1: `{ "check": "<shell command>" }`, run through `/bin/sh -c` as
 * it always was — so a repository registered before v2 keeps landing
 * unchanged.
 */
const ProjectFileV1Schema = z.strictObject({ check: z.string().min(1) });

/** A manifest, normalized: every command an argv with its bounds. */
export interface ProjectManifest {
  /** Which shape the file was written in. */
  version: 1 | 2;
  commands: Readonly<Record<string, ProjectCommand>>;
  /** The `app` block; `null` when the manifest declares none (v1 never does). */
  app: ProjectAppManifest | null;
}

/** v1 is a file holding `check` and nothing else; anything else is read as v2. */
function isV1Shaped(json: unknown): boolean {
  return (
    typeof json === "object" &&
    json !== null &&
    !Array.isArray(json) &&
    Object.keys(json).length === 1 &&
    "check" in json
  );
}

function normalizeV1(
  file: z.infer<typeof ProjectFileV1Schema>,
): ProjectManifest {
  return {
    version: 1,
    commands: {
      check: {
        argv: ["/bin/sh", "-c", file.check],
        units: 1,
        timeoutMinutes: PROJECT_COMMAND_DEFAULT_TIMEOUT_MINUTES,
      },
    },
    app: null,
  };
}

function normalizeV2(
  file: z.infer<typeof ProjectFileV2Schema>,
): ProjectManifest {
  return {
    version: 2,
    commands: Object.fromEntries(
      Object.entries(file.commands ?? {}).map(([name, decl]) => [
        name,
        normalizeCommand(decl),
      ]),
    ),
    app: file.app ?? null,
  };
}

/** A manifest's text, parsed — or why it is not one. */
export type ProjectFileParse =
  | { kind: "ok"; manifest: ProjectManifest }
  | { kind: "invalid"; reason: string };

/**
 * `.equin/project.json`, parsed — v2, or v1 normalized to `commands.check`.
 * The one reading of the file: the land, the agent tool, the run records and
 * the project's app all see the same commands and the same app. The shape
 * picks the version (not a union), so a refusal names the field at fault.
 */
export function parseProjectFile(text: string): ProjectFileParse {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    return { kind: "invalid", reason: `not JSON: ${err.message}` };
  }
  if (isV1Shaped(json)) {
    const v1 = ProjectFileV1Schema.safeParse(json);
    return v1.success
      ? { kind: "ok", manifest: normalizeV1(v1.data) }
      : { kind: "invalid", reason: z.prettifyError(v1.error) };
  }
  const v2 = ProjectFileV2Schema.safeParse(json);
  return v2.success
    ? { kind: "ok", manifest: normalizeV2(v2.data) }
    : { kind: "invalid", reason: z.prettifyError(v2.error) };
}

/** A command as it reads in a sentence or a run's label: its argv, joined. */
export function commandLine(command: ProjectCommand): string {
  return command.argv
    .map((a) => (/^[\w@%+=:,./-]+$/.test(a) ? a : JSON.stringify(a)))
    .join(" ");
}
