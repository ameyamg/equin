import { envName } from "@plugins/infra/plugins/launcher/plugins/env-names/core";
import { z } from "zod";
import { cappedList } from "@plugins/packages/plugins/list-bound/core";

/**
 * The environment variable naming the file a project's command MAY write its
 * structured result to. Set for every run; the file is in equin's own run
 * directory, never in the project's checkout.
 */
export const RESULT_ENV = envName("RESULT");

/** The most steps / artifacts a result keeps: a check has a handful. */
export const RESULT_STEPS_MAX = 50;
export const RESULT_ARTIFACTS_MAX = 50;

/**
 * What a command MAY write to `$EQUIN_RESULT` (JSON). The exit code stays
 * the verdict; the result is what the run record, the agent tool's answer and
 * a failure report show instead of a log tail: "check failed at gdUnit4: 3
 * tests failed". Parsed loudly: a file that is not this fails the run with
 * the parse error, so a project's broken result writer is seen at once.
 */
export const ProjectRunResultSchema = z.strictObject({
  /** One line: what happened. */
  summary: z.string().min(1).max(2_000),
  /** The command's steps, in order — the first not ok is where it failed. */
  steps: cappedList(
    z.strictObject({
      name: z.string().min(1).max(200),
      ok: z.boolean(),
      /** A failing step's own words (a test name, an error line). */
      detail: z.string().max(4_000).optional(),
    }),
    { max: RESULT_STEPS_MAX },
  ).optional(),
  tests: z
    .strictObject({
      passed: z.number().int().nonnegative(),
      failed: z.number().int().nonnegative(),
      skipped: z.number().int().nonnegative().optional(),
    })
    .optional(),
  /** Files the command produced, relative to the checkout's root. */
  artifacts: cappedList(
    z.strictObject({
      path: z.string().min(1).max(1_000),
      label: z.string().max(200).optional(),
    }),
    { max: RESULT_ARTIFACTS_MAX },
  ).optional(),
});
export type ProjectRunResult = z.infer<typeof ProjectRunResultSchema>;

/** A result file's text, parsed — or why it is not a result. */
export type ProjectRunResultParse =
  | { kind: "ok"; result: ProjectRunResult }
  | { kind: "invalid"; reason: string };

export function parseProjectRunResult(text: string): ProjectRunResultParse {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    return { kind: "invalid", reason: `not JSON: ${err.message}` };
  }
  const parsed = ProjectRunResultSchema.safeParse(json);
  return parsed.success
    ? { kind: "ok", result: parsed.data }
    : { kind: "invalid", reason: z.prettifyError(parsed.error) };
}

/**
 * A result in a few lines, for an agent's answer: the summary, the tests'
 * counts, then each failed step with its detail.
 */
export function describeProjectRunResult(result: ProjectRunResult): string {
  const lines = [result.summary];
  if (result.tests)
    lines.push(
      `Tests: ${result.tests.passed} passed, ${result.tests.failed} failed${result.tests.skipped === undefined ? "" : `, ${result.tests.skipped} skipped`}.`,
    );
  for (const step of result.steps ?? []) {
    if (step.ok) continue;
    lines.push(
      `Failed step: ${step.name}${step.detail ? `\n${step.detail}` : ""}`,
    );
  }
  return lines.join("\n");
}
