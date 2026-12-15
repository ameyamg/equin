import type { UnreachableCode } from "./unreachable";

/**
 * The words a tool run as a child prints when it never reached its host,
 * lower-cased, with the code each stands for — first match wins. They are
 * the C library's own (`strerror`, `gai_strerror`) as OpenSSH, git and curl
 * print them, and Go's resolver's (`gh`): the OS's words, not a tool's, so
 * one table reads every tool.
 *
 * Not here, on purpose, as in {@link UNREACHABLE_CODES}: a timeout (`timed
 * out`, the host may be up and slow, or the request sent), a reset or a
 * closed connection (the host was reached).
 */
const PHRASES: ReadonlyArray<readonly [string, UnreachableCode]> = [
  // The resolver could not answer right now (EAI_AGAIN; Go's "server
  // misbehaving" is its own resolver failing). First: a tool's own lead-in
  // ("Could not resolve hostname x: …") precedes the resolver's words.
  ["temporary failure in name resolution", "EAI_AGAIN"],
  ["server misbehaving", "EAI_AGAIN"],
  // The name did not resolve: getaddrinfo (OpenSSH: "Could not resolve
  // hostname x: nodename nor servname provided, or not known"; git: "Could
  // not resolve host: x"; Go: "lookup x: no such host").
  ["could not resolve host", "ENOTFOUND"],
  ["nodename nor servname", "ENOTFOUND"],
  ["name or service not known", "ENOTFOUND"],
  ["no such host", "ENOTFOUND"],
  ["connection refused", "ECONNREFUSED"],
  ["network is unreachable", "ENETUNREACH"],
  ["no route to host", "EHOSTUNREACH"],
  ["network is down", "ENETDOWN"],
  ["host is down", "EHOSTDOWN"],
];

/**
 * The could-not-reach code a child process's own words name (its stderr), or
 * null when they name none. For a tool whose only report is its text (ssh,
 * git, gh); a caller that holds the error a call threw reads
 * {@link unreachableCodeOf} instead.
 *
 * The text must be the tool's own about ITS connection: a line relaying
 * another connection's failure (ssh's `open failed: connect failed:
 * Connection refused` for a forward's target, an HTTP body) is the caller's
 * to leave out.
 */
export function unreachableCodeOfText(text: string): UnreachableCode | null {
  const lower = text.toLowerCase();
  for (const [phrase, code] of PHRASES) {
    if (lower.includes(phrase)) return code;
  }
  return null;
}
