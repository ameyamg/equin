import {
  SpawnFailedError,
  spawnExpectOk,
} from "@plugins/infra/plugins/spawn/core";

/** One `gh api` call's bound: a REST call, a few hundred ms when GitHub answers. */
export const GH_API_TIMEOUT_MS = 30_000;

/**
 * GitHub was never reached: the request did not get past DNS or the connect
 * (a laptop just woken, its Wi-Fi not back yet). It says nothing about GitHub
 * or the request, so it is a state to wait out — not a crash. A caller that
 * owes the work keeps owing it and asks again on its next signal.
 */
export class GhUnreachableError extends Error {
  constructor(
    readonly argv: readonly string[],
    /** gh's own words for it, first line. */
    readonly detail: string,
    cause: SpawnFailedError,
  ) {
    super(`could not reach GitHub (${detail})`, { cause });
    this.name = "GhUnreachableError";
  }
}

/**
 * The connect-level failures gh prints, lower-cased. gh writes
 * `error connecting to <host>` + `check your internet connection …` for a DNS
 * failure (its `printError`), and Go's own dial error for the rest
 * (`dial tcp …: connect: network is unreachable`).
 */
const UNREACHABLE = [
  "error connecting to ",
  "check your internet connection",
  "no such host",
  "network is unreachable",
  "no route to host",
  "connection refused",
  "temporary failure in name resolution",
  "server misbehaving",
];

/**
 * Why a failed `gh api` never reached GitHub, or `null` when it did (or may
 * have). An answer from GitHub always carries its status (`gh: Not Found
 * (HTTP 404)`), so a stderr naming one is never unreachable, whatever else it
 * says. A reset or a timeout mid-request is not claimed either: GitHub may
 * have answered.
 */
export function ghUnreachableDetail(stderr: string): string | null {
  if (/\(HTTP \d{3}\)/.test(stderr)) return null;
  const lower = stderr.toLowerCase();
  if (!UNREACHABLE.some((p) => lower.includes(p))) return null;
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
    const detail = ghUnreachableDetail(err.stderr);
    if (detail === null) throw err;
    throw new GhUnreachableError(argv, detail, err);
  }
}
