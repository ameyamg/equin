import {
  GUARD_CRASH_TEXT_MAX,
  GUARD_CRASHED_KIND,
  guardCrashedMessage,
  type GuardCrashedPayload,
} from "@plugins/reports/plugins/guard-crashed/core";
import type {
  MergeBaseResult,
  ProcessReport,
} from "@plugins/reports/plugins/outbox/plugins/file/core";

// A guard that threw used to reach exactly one place: the stderr of the hook
// the agent's call was blocked by. Nobody else saw it unless the user pasted it
// somewhere (2026-12-18, task-1797603512). So the runner — the one place every
// guard's `check` is called — files it as a report, through the report outbox
// (the hook has no server), and still throws: the bootstrap's fallback to
// main's guard, and the block when that crashes too, are unchanged.

/** What filing a crash came to — named in the error the agent reads. */
export type CrashFiling =
  | { kind: "filed" }
  /** This checkout's own edit to the crashing code: its agent sees it, main may not have it. */
  | { kind: "own-edit"; paths: string[] }
  | { kind: "not-filed"; why: string };

/**
 * Where a crash goes. The real one (`bin/crash-sink.ts`: the outbox and git)
 * is loaded by the hook only once a guard has crashed, so the outbox writer
 * and the spawn layer never weigh on a call no guard crashes on (measured:
 * 20–40 ms of module load on every call, statically imported). A test passes
 * a fake.
 */
export interface CrashReportSink {
  /** Never rejects — `fileReportFromProcess`'s contract. */
  file(report: ProcessReport): Promise<{ outcome: string }>;
  /** Never rejects — `mergeBaseWithMain`'s contract. */
  mergeBase(): Promise<MergeBaseResult>;
  /** Whether the checkout's files at `paths` differ from `mergeBase` (committed or not). */
  changedSince(mergeBase: string, paths: readonly string[]): Promise<boolean>;
}

/** What the runner knows about the call a guard crashed on. */
export interface CrashedCall {
  guard: string;
  tool: string;
  toolInput: unknown;
  cwd: string;
  transcript: string | null;
}

/**
 * The error a crashing guard turns into: it says, first, that the guard is at
 * fault and what became of the report, then carries the guard's own stack —
 * the bootstrap prints this error's stack, so both reach the agent.
 */
export class GuardCrashError extends Error {
  constructor(call: CrashedCall, filing: CrashFiling, cause: unknown) {
    super(
      `guard \`${call.guard}\` crashed judging this ${call.tool} call — a bug in the guard, not in your command. ${filingNote(filing)}`,
      { cause },
    );
    this.name = "GuardCrashError";
    const inner =
      cause instanceof Error ? (cause.stack ?? cause.message) : String(cause);
    this.stack = `${this.name}: ${this.message}\n${inner}`;
  }
}

function filingNote(filing: CrashFiling): string {
  switch (filing.kind) {
    case "filed":
      return "It was filed as a guard-crashed report for the harness's owner; you need not relay it.";
    case "own-edit":
      return `Not reported: this checkout changed the crashing code (${filing.paths.join(", ")}), so the crash is its own edit's to fix.`;
    case "not-filed":
      return `It could NOT be filed as a report (${filing.why}): tell the user, with the stack below.`;
  }
}

/** The repo files on `stack`, relative to `root`, innermost first — dependencies and paths outside it left out. */
export function repoFramesOf(
  stack: string,
  root: string,
): { fn: string; path: string }[] {
  const frames: { fn: string; path: string }[] = [];
  for (const line of stack.split("\n")) {
    // `at fn (/abs/path.ts:12:3)` or `at /abs/path.ts:12:3`
    const m = /^\s*at (?:(.+?) \()?(\/[^():]+):\d+(?::\d+)?\)?\s*$/.exec(line);
    if (!m) continue;
    // Stack paths are absolute and already normalized: a prefix is the test.
    if (!m[2]!.startsWith(`${root}/`)) continue;
    const rel = m[2]!.slice(root.length + 1);
    if (rel.split("/").includes("node_modules")) continue;
    frames.push({ fn: m[1] ?? "anonymous", path: rel });
  }
  return frames;
}

function cut(text: string): string {
  return text.length > GUARD_CRASH_TEXT_MAX
    ? `${text.slice(0, GUARD_CRASH_TEXT_MAX)}…`
    : text;
}

function stringify(value: unknown): string {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch (err) {
    if (!(err instanceof Error)) throw err;
    return `<unserializable: ${err.message}>`;
  }
}

/** The report's payload, from the crash and the call, and the repo files on its stack. */
export function crashPayload(
  call: CrashedCall,
  error: unknown,
  root: string,
): { payload: GuardCrashedPayload; paths: string[] } {
  const isError = error instanceof Error;
  const rawStack = isError ? (error.stack ?? error.message) : String(error);
  const frames = repoFramesOf(rawStack, root);
  const code = isError ? (error as NodeJS.ErrnoException).code : undefined;
  const top = frames[0];
  const payload: GuardCrashedPayload = {
    guard: call.guard,
    tool: call.tool,
    toolInput: cut(stringify(call.toolInput)),
    errorName: isError ? error.name : "non-error",
    errorCode: typeof code === "string" ? code : null,
    errorMessage: cut(isError ? error.message : String(error)),
    stack: cut(rawStack.split(`${root}/`).join("")),
    topFrame: top ? `${top.fn} @ ${top.path}` : null,
    checkout: root.slice(root.lastIndexOf("/") + 1),
    transcript: call.transcript,
    cwd: call.cwd,
  };
  return { payload, paths: [...new Set(frames.map((f) => f.path))].sort() };
}

/**
 * File one guard crash. Never throws: a crash it cannot file is said so in the
 * error the agent reads, which is all a dying hook can still do.
 *
 * A crash in code this checkout changed since it branched from main is not
 * filed: its agent sees it on its own call (main's guard judges meanwhile),
 * and main may not have the code at all. Everything else — main's own guard,
 * a worktree behind main — is filed with the crashing files as its `code`, so
 * the outbox's staleness rule drops it when main has since changed them.
 */
export async function fileGuardCrash(
  call: CrashedCall,
  error: unknown,
  root: string,
  loadSink: () => Promise<CrashReportSink>,
): Promise<CrashFiling> {
  try {
    const sink = await loadSink();
    const { payload, paths } = crashPayload(call, error, root);
    const base = await sink.mergeBase();
    if (base.ok && paths.length > 0) {
      if (await sink.changedSince(base.mergeBase, paths))
        return { kind: "own-edit", paths };
    }
    const filed = await sink.file({
      kind: GUARD_CRASHED_KIND,
      message: guardCrashedMessage(payload),
      data: payload,
      // No branch point: filed without one — main files it unchecked, erring
      // toward a report, never toward silence.
      ...(base.ok ? { code: { mergeBase: base.mergeBase, paths } } : {}),
    });
    return filed.outcome === "written"
      ? { kind: "filed" }
      : {
          kind: "not-filed",
          why: `the report outbox answered ${filed.outcome}`,
        };
  } catch (err) {
    return {
      kind: "not-filed",
      why: err instanceof Error ? err.message : String(err),
    };
  }
}
