/**
 * A deploy refusal as data: the CLI's sentence, and — when the fix is
 * something the user does somewhere else in the app — a typed remedy the UI
 * turns into the action itself (a button to the place), so no surface has to
 * read the sentence to find out where to send the user.
 *
 * The CLI states it as transcript lines ({@link refusalLines}); the run ledger
 * reads it back from the leg's transcript tail ({@link readRefusal}). Both
 * halves live here so the line format is one declaration, not a coupling
 * between two files that have to agree.
 */
import { z } from "zod";
import {
  UnreachableFailureSchema,
  type UnreachableFailure,
} from "@plugins/packages/plugins/unreachable/core";

/**
 * What the user does to clear a refusal, as data.
 *
 * - `account`: connect or fix an account in Settings → Accounts. `accountId`
 *   is the account pane's id (an `Auth.Provider` / `Auth.Integration` id) —
 *   the consumer names the account by its own contribution, never by a title
 *   carried here.
 */
export const DeployRemedySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("account"), accountId: z.string().min(1) }),
]);
export type DeployRemedy = z.infer<typeof DeployRemedySchema>;

/** The prefix of the line stating a refusal's sentence (human-readable). */
export const DEPLOY_REFUSAL_PREFIX = "deploy: ";

/**
 * The prefix of the line carrying a refusal's remedy, as JSON. Only a refusal
 * prints it, and a refusal exits, so the last one in a transcript is the
 * refusal's.
 */
export const DEPLOY_REMEDY_PREFIX = "deploy-remedy: ";

/**
 * The prefix of the line carrying a refusal's dial, as JSON
 * ({@link UnreachableFailureSchema}): the CLI's connection to the box never
 * reached it (the name did not resolve, no route — this computer offline),
 * so the run's failure folds under the internet cause while an outage is
 * confirmed. Only a refusal prints it.
 */
export const DEPLOY_DIAL_PREFIX = "deploy-dial: ";

/**
 * The prefix of the line that marks a failure as equin's OWN — a script or
 * command it generated broke on the box (it ran, after a good connect, and
 * exited non-zero) — as JSON ({@link DeployFaultSchema}). Without it a failure
 * is a refusal: the user's to act on. With it, the run also files a report.
 */
export const DEPLOY_FAULT_PREFIX = "deploy-fault: ";

/**
 * What broke, for the report a fault files: `step` names the failing step
 * stably (the script or command, never a value that changes per run — it is
 * part of the report's dedup key), `output` is the box's own words (its
 * stderr tail).
 */
export const DeployFaultSchema = z.object({
  step: z.string().min(1),
  output: z.string(),
});
export type DeployFault = z.infer<typeof DeployFaultSchema>;

/** The most of the box's output a fault line carries (its tail). */
export const DEPLOY_FAULT_OUTPUT_MAX = 16_000;

/**
 * How a deploy command ends, declared where it ends: every exit of the CLI
 * says which kind it is, so the reader never guesses from the sentence.
 *
 * - `refusal`: the user acts (a never-verified server, a missing bundle, an
 *   unapproved deploy secret, an unreachable host) — a run verdict and a
 *   banner, nothing more.
 * - `fault`: equin's own code broke on the box — the same verdict and banner,
 *   and a report, so a bug in our converge / ship scripts reaches the Reports
 *   funnel instead of waiting for someone to look at the site page.
 */
export type DeployFailure =
  | {
      readonly kind: "refusal";
      readonly message: string;
      readonly remedy: DeployRemedy | null;
      /** The dial that never reached the box, or null: the refusal is the user's own to act on. */
      readonly dial: UnreachableFailure | null;
    }
  | {
      readonly kind: "fault";
      readonly message: string;
      readonly fault: DeployFault;
    };

/** The lines a failure prints: its sentence, then its remedy or its fault. */
export function failureLines(failure: DeployFailure): string[] {
  switch (failure.kind) {
    case "refusal": {
      const lines = refusalLines(failure.message, failure.remedy);
      if (failure.dial !== null)
        lines.push(`${DEPLOY_DIAL_PREFIX}${JSON.stringify(failure.dial)}`);
      return lines;
    }
    case "fault": {
      const output = failure.fault.output;
      const fault: DeployFault = {
        step: failure.fault.step,
        output:
          output.length <= DEPLOY_FAULT_OUTPUT_MAX
            ? output
            : output.slice(-DEPLOY_FAULT_OUTPUT_MAX),
      };
      return [
        `${DEPLOY_REFUSAL_PREFIX}${failure.message}`,
        `${DEPLOY_FAULT_PREFIX}${JSON.stringify(fault)}`,
      ];
    }
  }
}

/** The lines a refusal prints: its sentence, then its remedy when it has one. */
export function refusalLines(
  message: string,
  remedy: DeployRemedy | null,
): string[] {
  const lines = [`${DEPLOY_REFUSAL_PREFIX}${message}`];
  if (remedy !== null) {
    lines.push(`${DEPLOY_REMEDY_PREFIX}${JSON.stringify(remedy)}`);
  }
  return lines;
}

/** A transcript's refusal, as {@link readRefusal} found it. */
export type ReadRefusal =
  | { readonly kind: "none" }
  | {
      readonly kind: "refused";
      readonly message: string;
      readonly remedy: DeployRemedy | null;
      /** The refusal's dial line, when the box was never reached. */
      readonly dial: UnreachableFailure | null;
    }
  /** The CLI declared this failure equin's own ({@link DEPLOY_FAULT_PREFIX}). */
  | {
      readonly kind: "fault";
      readonly message: string;
      readonly fault: DeployFault;
    }
  /** A remedy line that does not parse: a CLI and a reader out of step. */
  | {
      readonly kind: "malformed-remedy";
      readonly message: string;
      readonly line: string;
      readonly error: string;
      readonly dial: UnreachableFailure | null;
    };

/**
 * The refusal stated in a transcript's lines (oldest first): its first
 * refusal line's sentence, and its last remedy line parsed against
 * {@link DeployRemedySchema}.
 */
export function readRefusal(lines: readonly string[]): ReadRefusal {
  const refusal = lines.find((line) => line.startsWith(DEPLOY_REFUSAL_PREFIX));
  if (refusal === undefined) return { kind: "none" };
  const sentence = refusal.slice(DEPLOY_REFUSAL_PREFIX.length);
  const faultLine = lines.findLast((line) =>
    line.startsWith(DEPLOY_FAULT_PREFIX),
  );
  if (faultLine !== undefined) {
    return { kind: "fault", message: sentence, fault: readFault(faultLine) };
  }
  const { dial, unreadable } = readDial(lines);
  const message =
    unreadable === null
      ? sentence
      : `${sentence} (its dial line could not be read: ${unreadable})`;
  const remedyLine = lines.findLast((line) =>
    line.startsWith(DEPLOY_REMEDY_PREFIX),
  );
  if (remedyLine === undefined) {
    return { kind: "refused", message, remedy: null, dial };
  }
  const json = remedyLine.slice(DEPLOY_REMEDY_PREFIX.length);
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    return {
      kind: "malformed-remedy",
      message,
      line: remedyLine,
      error: err.message,
      dial,
    };
  }
  const parsed = DeployRemedySchema.safeParse(value);
  if (!parsed.success) {
    return {
      kind: "malformed-remedy",
      message,
      line: remedyLine,
      error: parsed.error.message,
      dial,
    };
  }
  return { kind: "refused", message, remedy: parsed.data, dial };
}

/**
 * A refusal's dial line, parsed. One that does not parse is a CLI and a
 * reader out of step: no dial (the run reads as its own failure), and the
 * reason said in the run's message — never a throw, which would leave the
 * run's row (the server's lock) open for every close that reads it.
 */
function readDial(lines: readonly string[]): {
  dial: UnreachableFailure | null;
  unreadable: string | null;
} {
  const line = lines.findLast((l) => l.startsWith(DEPLOY_DIAL_PREFIX));
  if (line === undefined) return { dial: null, unreadable: null };
  let value: unknown;
  try {
    value = JSON.parse(line.slice(DEPLOY_DIAL_PREFIX.length));
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    return { dial: null, unreadable: `${err.message} — ${line}` };
  }
  const parsed = UnreachableFailureSchema.safeParse(value);
  return parsed.success
    ? { dial: parsed.data, unreadable: null }
    : { dial: null, unreadable: `${parsed.error.message} — ${line}` };
}

/**
 * A fault line's payload. One that does not parse is a CLI and a reader out of
 * step — still a fault (the CLI declared it one), so it is kept with the raw
 * line as its output rather than dropped.
 */
function readFault(line: string): DeployFault {
  const json = line.slice(DEPLOY_FAULT_PREFIX.length);
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    return { step: "unreadable-fault-line", output: `${err.message}: ${line}` };
  }
  const parsed = DeployFaultSchema.safeParse(value);
  return parsed.success
    ? parsed.data
    : {
        step: "unreadable-fault-line",
        output: `${parsed.error.message}: ${line}`,
      };
}
