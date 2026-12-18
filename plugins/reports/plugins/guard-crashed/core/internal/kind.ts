import { z } from "zod";

/**
 * The guard-crash report kind, spelled once: a PreToolUse guard that threw
 * while judging a tool call, instead of answering allow / deny / inform /
 * rewrite. Filed by the guard runner (`framework/tooling/guards`,
 * `core/crash-report.ts`) through the report outbox — the hook is a process
 * with no server.
 *
 * 2026-12-18 (task-1797603512): a Bash write under ~/Downloads made
 * `realTargetSync` throw EPERM (macOS privacy protection), crashing
 * `main-writes` in the worktree's guard and in main's fallback alike. The call
 * was blocked with a stack only that agent saw; the user had to paste it into a
 * new conversation for anyone to act on it.
 */
export const GUARD_CRASHED_KIND = "guard-crashed";

/** The most characters of a stack / tool input a report keeps. */
export const GUARD_CRASH_TEXT_MAX = 4000;

export const GuardCrashedPayloadSchema = z.object({
  /** The guard's `name` (its `defineGuard` id). */
  guard: z.string(),
  /** The tool call it was judging (`Bash`, `Write`, `mcp__…`). */
  tool: z.string(),
  /** The call's input as JSON, cut at {@link GUARD_CRASH_TEXT_MAX}: what reproduces it. */
  toolInput: z.string(),
  /** The thrown error's class name (`Error`, `TypeError`, …), or `non-error` for a thrown value that is not one. */
  errorName: z.string(),
  /** A Node system error's code (`EPERM`, `ENOENT`), else null. */
  errorCode: z.string().nullable(),
  errorMessage: z.string(),
  /** The error's stack, repo paths made relative, cut at {@link GUARD_CRASH_TEXT_MAX}. */
  stack: z.string(),
  /**
   * The innermost stack frame in this repo's code (`fn @ path`, no line), or
   * null when none is: what the fingerprint keys on beside the guard and the
   * error, so one bug stays one row while its line numbers move.
   */
  topFrame: z.string().nullable(),
  /** The checkout whose guard crashed (its directory name: `att-…`, a main slot). */
  checkout: z.string(),
  /** The session's transcript, when the payload named one. */
  transcript: z.string().nullable(),
  /** The call's working directory. */
  cwd: z.string(),
});
export type GuardCrashedPayload = z.infer<typeof GuardCrashedPayloadSchema>;

/**
 * One row per guard, error class / code and crashing frame: the message
 * carries the call's own paths, so it would split one bug into a row per call.
 */
export function guardCrashedFingerprint(d: GuardCrashedPayload): string {
  return [
    GUARD_CRASHED_KIND,
    d.guard,
    d.errorCode ?? d.errorName,
    d.topFrame ?? "no-repo-frame",
  ].join(":");
}

/** `guard main-writes crashed judging a Bash call: EPERM: operation not permitted, lstat '…'`. */
export function guardCrashedMessage(d: GuardCrashedPayload): string {
  const first = d.errorMessage.split("\n", 1)[0] ?? "";
  return `guard ${d.guard} crashed judging a ${d.tool} call: ${first.slice(0, 300)}`;
}
