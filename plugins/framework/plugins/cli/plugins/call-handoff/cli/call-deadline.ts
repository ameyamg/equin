import {
  readEnv,
  unsetEnv,
} from "@plugins/infra/plugins/launcher/plugins/env-names/core";

/**
 * The call deadline the agent's `call-deadline` guard exported into this call,
 * TAKEN: read and removed from this process's environment, so nothing this
 * command starts inherits it.
 *
 * The deadline belongs to the commands the call itself runs, not to what they
 * run in turn. Every `./equin` command takes it as it starts, a hand-off op
 * or not. Before this rule a command that is no hand-off op passed it on: on
 * 2026-12-14 a call `./equin build …; ./equin deps upgrade …` got a deadline
 * for its `build`, and `deps upgrade`'s gates (`./equin test` / `./equin
 * check`, spawned with this process's env) saw it, handed themselves off at
 * it and exited 70. The upgrade read that as "no finished run" and aborted
 * after ~1 h of gates. A child of an `./equin` command runs inside that
 * command, so the command's own hand-off (or the lack of one) already decides
 * whether the child lives past the call.
 *
 * Removing it from `process.env` reaches every child spawned with
 * `process.env` (the spawn primitive, `node:child_process`); only a raw
 * `Bun.spawn` with no `env` still gets the environment the process started
 * with, and `spawn-safety/no-raw-bun-spawn` keeps those out.
 *
 * Take it only once the command is resolved and after any re-exec of this
 * same process (`enterOwnOpScope`): the re-executed image must still see it.
 */
export function takeCallDeadline(): number | null {
  const raw = readEnv("CALL_DEADLINE");
  if (raw === undefined) return null;
  unsetEnv("CALL_DEADLINE");
  const deadline = Number(raw);
  if (!Number.isFinite(deadline))
    throw new Error(
      `The call deadline is not an epoch-ms instant: ${JSON.stringify(raw)}.`,
    );
  return deadline;
}
