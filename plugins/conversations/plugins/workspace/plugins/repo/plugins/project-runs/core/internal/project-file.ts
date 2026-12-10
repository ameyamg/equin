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
 * Manifest v2: `commands` maps a name to an argv, a bare path, or
 * `{ argv, units?, timeoutMinutes? }`. `check` is the one `land` runs.
 * Unknown top-level keys are kept out of the parse result but allowed, so a
 * manifest that declares more (an `app`, read by another plugin) still parses.
 */
const ProjectFileV2Schema = z.object({
  commands: z.record(ProjectCommandNameSchema, ProjectCommandDeclSchema),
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
}

/**
 * `.equin/project.json`, parsed — v2, or v1 normalized to `commands.check`.
 * The one reading of the file: the land, the agent tool and the run records
 * all see the same commands.
 */
export const ProjectFileSchema: z.ZodType<ProjectManifest, unknown> = z
  .union([ProjectFileV1Schema, ProjectFileV2Schema])
  .transform((file): ProjectManifest => {
    if ("check" in file)
      return {
        version: 1,
        commands: {
          check: {
            argv: ["/bin/sh", "-c", file.check],
            units: 1,
            timeoutMinutes: PROJECT_COMMAND_DEFAULT_TIMEOUT_MINUTES,
          },
        },
      };
    return {
      version: 2,
      commands: Object.fromEntries(
        Object.entries(file.commands).map(([name, decl]) => [
          name,
          normalizeCommand(decl),
        ]),
      ),
    };
  });

/** A manifest's text, parsed — or why it is not one. */
export type ProjectFileParse =
  | { kind: "ok"; manifest: ProjectManifest }
  | { kind: "invalid"; reason: string };

export function parseProjectFile(text: string): ProjectFileParse {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    return { kind: "invalid", reason: `not JSON: ${err.message}` };
  }
  const parsed = ProjectFileSchema.safeParse(json);
  return parsed.success
    ? { kind: "ok", manifest: parsed.data }
    : { kind: "invalid", reason: z.prettifyError(parsed.error) };
}

/** A command as it reads in a sentence or a run's label: its argv, joined. */
export function commandLine(command: ProjectCommand): string {
  return command.argv
    .map((a) => (/^[\w@%+=:,./-]+$/.test(a) ? a : JSON.stringify(a)))
    .join(" ");
}
