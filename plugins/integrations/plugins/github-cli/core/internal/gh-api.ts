import {
  SpawnFailedError,
  spawnExpectOk,
} from "@plugins/infra/plugins/spawn/core";
import {
  UnreachableError,
  unreachableCodeOfText,
  type UnreachableCode,
} from "@plugins/packages/plugins/unreachable/core";

/** The host `gh api` calls (github.com's API). */
const GH_API_HOST = "api.github.com";

/** One `gh api` call's bound: a REST call, a few hundred ms when GitHub answers. */
export const GH_API_TIMEOUT_MS = 30_000;

/**
 * GitHub was never reached: the request did not get past DNS or the connect
 * (a laptop just woken, its Wi-Fi not back yet). It says nothing about GitHub
 * or the request, so it is a state to wait out — not a crash. A caller that
 * owes the work keeps owing it and asks again on its next signal.
 */
export class GhUnreachableError extends UnreachableError {
  constructor(
    readonly argv: readonly string[],
    /** gh's own words for it, first line. */
    readonly detail: string,
    cause: SpawnFailedError,
    code: UnreachableCode,
  ) {
    super(
      { host: GH_API_HOST, code, at: Date.now(), cause },
      `could not reach GitHub (${detail})`,
    );
    this.name = "GhUnreachableError";
  }
}

/**
 * gh's own lead-in for a name that did not resolve (its `printError`:
 * `error connecting to <host>` + `check your internet connection …`), which
 * need not carry the resolver's words. Go's own dial errors for the rest
 * (`dial tcp …: connect: network is unreachable`) are the OS's words,
 * `unreachableCodeOfText`'s.
 */
const GH_DNS_LEAD_INS = [
  "error connecting to ",
  "check your internet connection",
];

/** The could-not-reach code a failed `gh api`'s stderr names, or `null`. */
function ghUnreachableCode(stderr: string): UnreachableCode | null {
  if (/\(HTTP \d{3}\)/.test(stderr)) return null;
  const code = unreachableCodeOfText(stderr);
  if (code !== null) return code;
  const lower = stderr.toLowerCase();
  return GH_DNS_LEAD_INS.some((p) => lower.includes(p)) ? "ENOTFOUND" : null;
}

/**
 * Why a failed `gh api` never reached GitHub, or `null` when it did (or may
 * have). An answer from GitHub always carries its status (`gh: Not Found
 * (HTTP 404)`), so a stderr naming one is never unreachable, whatever else it
 * says. A reset or a timeout mid-request is not claimed either: GitHub may
 * have answered.
 */
export function ghUnreachableDetail(stderr: string): string | null {
  if (ghUnreachableCode(stderr) === null) return null;
  return stderr.trim().split("\n")[0]?.trim() ?? "";
}

/**
 * `gh api <args…>`: its stdout. Throws {@link GhUnreachableError} when GitHub
 * was never reached, and `SpawnFailedError` when it was and answered an
 * error (its stderr names the HTTP status) — so a caller reports only what
 * GitHub said.
 */
export async function ghApiCall(
  gh: string,
  args: readonly string[],
  opts: { signal?: AbortSignal } = {},
): Promise<string> {
  const argv = [gh, "api", ...args];
  try {
    const { stdout } = await spawnExpectOk(argv, {
      timeoutMs: GH_API_TIMEOUT_MS,
      signal: opts.signal,
    });
    return stdout;
  } catch (err) {
    if (!(err instanceof SpawnFailedError) || err.timedOut) throw err;
    const code = ghUnreachableCode(err.stderr);
    if (code === null) throw err;
    const detail = err.stderr.trim().split("\n")[0]?.trim() ?? "";
    throw new GhUnreachableError(argv, detail, err, code);
  }
}
