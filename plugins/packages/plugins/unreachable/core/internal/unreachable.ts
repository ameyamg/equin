/**
 * The codes a Bun or Node network call fails with when it never reached the
 * host — no answer about the request, only "could not get there". Measured on
 * Bun 1.4.5 (macOS, 2026-12-15) where marked; the rest are the POSIX connect
 * errors Bun's fetch and node:net pass through as `code`, and the two names
 * older Bun versions put on fetch's error.
 *
 * Not here, on purpose: `ECONNRESET` (the host was reached and dropped the
 * connection — Bun also answers a TLS failure with it), TLS certificate codes
 * (a host answered with a certificate we refuse), `EAFNOSUPPORT` (a broadcast
 * or multicast URL: a wrong address, measured), and a `TimeoutError` /
 * `AbortError` (the caller's own deadline or cancel, not the network's verdict),
 * `ETIMEDOUT` (TCP also raises it on an established connection — a retransmit
 * or keepalive timeout — after the request may have gone out).
 *
 * Even so, "could not reach" is not a promise the request was never sent: a
 * route lost mid-request answers `ENETUNREACH` too. A caller that must not
 * send twice (a paid generation, an email) still treats it as maybe-sent.
 */
export const UNREACHABLE_CODES = [
  // The name did not resolve. Measured: fetch to an unknown or `.invalid`
  // name, and node:dns lookup, both `ENOTFOUND` (getaddrinfo).
  "ENOTFOUND",
  // The resolver could not answer right now (getaddrinfo's EAI_AGAIN).
  "EAI_AGAIN",
  // Nothing listens there. Measured: fetch and node:net to 127.0.0.1:1 / [::1]:1.
  "ECONNREFUSED",
  // No route to the network or host, the interface down.
  "ENETUNREACH",
  "EHOSTUNREACH",
  "ENETDOWN",
  "EHOSTDOWN",
  // A unix-socket fetch to a path with no socket. Measured: fetch with
  // `unix:` a missing path.
  "ENOENT",
  // The names older Bun versions gave fetch's dial failures.
  "ConnectionRefused",
  "FailedToOpenSocket",
] as const;

export type UnreachableCode = (typeof UNREACHABLE_CODES)[number];

const CODES: ReadonlySet<string> = new Set(UNREACHABLE_CODES);

/**
 * The could-not-reach code of an error a network call threw, or null when the
 * error is anything else (a refusal, a reset, a bug, a deadline). Reads the
 * error's own `code` only, never its message or its cause.
 *
 * An {@link UnreachableError} answers its code, so a call through a client
 * that already classified (integrations/billing) reads the same.
 */
export function unreachableCodeOf(err: unknown): UnreachableCode | null {
  if (!(err instanceof Error)) return null;
  const code = (err as { code?: unknown }).code;
  return typeof code === "string" && CODES.has(code)
    ? (code as UnreachableCode)
    : null;
}

/**
 * A network call that never reached its host: the name did not resolve,
 * nothing answered, no route. Not a bug of the caller's and not the host's
 * answer — the machine's network or the host's absence. `cause` is the error
 * the call threw.
 */
export class UnreachableError extends Error {
  /** The host the call was for (a hostname, an IP, or a socket path). */
  readonly host: string;
  /** What the network call failed with (`ENOTFOUND`, `ECONNREFUSED`, …). */
  readonly code: UnreachableCode;
  /** When it failed, epoch ms. */
  readonly at: number;

  constructor(
    fields: { host: string; code: UnreachableCode; at: number; cause: unknown },
    message = `Could not reach ${fields.host} (${fields.code})`,
  ) {
    super(message, { cause: fields.cause });
    this.name = "UnreachableError";
    this.host = fields.host;
    this.code = fields.code;
    this.at = fields.at;
  }
}

/**
 * What to throw for an error a network call to `host` threw: an
 * {@link UnreachableError} when it never reached the host, else `err` itself,
 * untouched. An error already classified is returned as is.
 *
 * `throw classifyNetworkError(err, host)` in the call's catch.
 */
export function classifyNetworkError(
  err: unknown,
  host: string,
  now: () => number = Date.now,
): unknown {
  if (err instanceof UnreachableError) return err;
  const code = unreachableCodeOf(err);
  if (code === null) return err;
  return new UnreachableError({ host, code, at: now(), cause: err });
}
