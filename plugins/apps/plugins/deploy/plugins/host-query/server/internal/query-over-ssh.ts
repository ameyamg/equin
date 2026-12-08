import type { z } from "zod";
import type { SshTarget } from "@plugins/infra/plugins/ssh/server";
import type {
  LinkRequest,
  LinkRequestOutcome,
} from "@plugins/apps/plugins/deploy/plugins/box-link/plugins/link-key/server";
import { HOST_ONLY_PREFIX } from "@plugins/apps/plugins/deploy/plugins/analytics/plugins/host-only/core";
import { CURL_EXIT, type HostQueryFailure } from "../../core";

/** How long the box may take to answer a read, once the forward is up. */
export const CURL_MAX_SECONDS = 10;
/**
 * One SSH session's whole budget: connect + a 10 s answer + slack. The link
 * dial gets its share ({@link LINK_CONNECT_MS}); `machine/`'s upload bounds
 * its own sessions with it.
 */
export const SSH_TIMEOUT_MS = 20_000;
/** The link forward's dial: connect and authenticate, before the request. */
export const LINK_CONNECT_MS = SSH_TIMEOUT_MS - CURL_MAX_SECONDS * 1000;

/** How much of an unparseable answer is echoed back to the UI. */
const ANSWER_HEAD_CHARS = 300;

/**
 * What a path may hold: the alphabet a URL path and query carry verbatim.
 * Callers encode their query (base64url, `URLSearchParams`) — both stay
 * inside it — so the request that reaches the gateway is exactly the path
 * the caller wrote, never one a URL parser re-spelled.
 */
const VERBATIM_PATH = /^[A-Za-z0-9/_.~?=&%+-]+$/;

/** What asking one deployment's box answered. */
export type HostQueryAnswer<T> =
  { kind: "answer"; value: T } | HostQueryFailure | { kind: "not-found" };

/**
 * Throws on a path outside the host-only prefix (Caddy does not refuse it
 * publicly, so it is not a host-only route) or one holding a character a URL
 * would re-spell (whitespace, a quote, a backslash, …).
 */
export function assertHostOnlyPath(caller: string, path: string): void {
  if (!path.startsWith(HOST_ONLY_PREFIX)) {
    throw new Error(
      `${caller}: ${path} is outside ${HOST_ONLY_PREFIX} — only host-only routes are reached over the link`,
    );
  }
  if (!VERBATIM_PATH.test(path)) {
    throw new Error(
      `${caller}: ${JSON.stringify(path)} holds characters a URL would re-spell — encode the query`,
    );
  }
}

/** The longest a write may wait for its answer (an import hashing a large file). */
export const CURL_WRITE_MAX_SECONDS_CAP = 600;

/**
 * How a write waits. `maxSeconds`: the box's deadline for the answer —
 * default {@link CURL_MAX_SECONDS}; a route doing work proportional to a file
 * (an import checking a video's sha256) passes more, up to
 * {@link CURL_WRITE_MAX_SECONDS_CAP}.
 */
export interface HostWriteOptions {
  maxSeconds?: number;
}

function writeMaxSeconds(opts: HostWriteOptions): number {
  const { maxSeconds = CURL_MAX_SECONDS } = opts;
  if (
    !Number.isInteger(maxSeconds) ||
    maxSeconds <= 0 ||
    maxSeconds > CURL_WRITE_MAX_SECONDS_CAP
  ) {
    throw new Error(
      `hostOnlyWriteOverSsh: maxSeconds must be an integer in 1..${CURL_WRITE_MAX_SECONDS_CAP}, got ${maxSeconds}`,
    );
  }
  return maxSeconds;
}

/**
 * How a read bounds what it takes from the box. `maxAnswerBytes`: an answer
 * longer than this is refused (`unreadable-answer`) before it is parsed — set
 * it whenever the answer carries content strangers wrote.
 */
export interface HostQueryOptions {
  maxAnswerBytes?: number;
}

function assertAnswerCap(opts: HostQueryOptions): void {
  const { maxAnswerBytes } = opts;
  if (
    maxAnswerBytes !== undefined &&
    !(Number.isInteger(maxAnswerBytes) && maxAnswerBytes > 0)
  ) {
    throw new Error(
      `hostOnlyQueryOverSsh: maxAnswerBytes must be a positive integer, got ${maxAnswerBytes}`,
    );
  }
}

/**
 * The request a read sends over the link: a GET of `path` to the install's
 * GATEWAY on its loopback port, never the backend socket — `hostOnly`
 * requires exactly the one proxy hop the gateway appends, so this is the only
 * path a host-only route answers on.
 */
export function hostQueryRequest(
  path: string,
  opts: HostQueryOptions = {},
): LinkRequest {
  assertHostOnlyPath("hostOnlyQueryOverSsh", path);
  assertAnswerCap(opts);
  return {
    pathAndQuery: path,
    method: "GET",
    answerMs: CURL_MAX_SECONDS * 1000,
    ...(opts.maxAnswerBytes === undefined
      ? {}
      : { maxAnswerBytes: opts.maxAnswerBytes }),
  };
}

/** The request a write sends: a POST, the JSON body (if any) as its body. */
export function hostWriteRequest(
  path: string,
  jsonBody: string | undefined,
  opts: HostWriteOptions = {},
): LinkRequest {
  assertHostOnlyPath("hostOnlyWriteOverSsh", path);
  return {
    pathAndQuery: path,
    method: "POST",
    answerMs: writeMaxSeconds(opts) * 1000,
    ...(jsonBody === undefined ? {} : { jsonBody }),
  };
}

function utf8Length(text: string): number {
  return new TextEncoder().encode(text).length;
}

/**
 * What one request over the link answered, parsed with `schema` or mapped
 * onto a failure:
 *
 * - the gateway answered → {@link mapHttpResponse} (an answer over the cap
 *   is refused unread);
 * - nothing answered → `request-failed` with the curl code that says the
 *   same (7: the port refused — the site is not running; 28: the deadline;
 *   `null`: the connection closed with no answer);
 * - the box refused the link key, or its key line does not permit this port
 *   → `link-not-installed` (deploy the site once: converge installs both);
 * - any other SSH failure → `ssh-failed` with its kind.
 */
export function mapLinkOutcome<T>(
  outcome: LinkRequestOutcome,
  path: string,
  schema: z.ZodType<T>,
  opts: HostQueryOptions = {},
): { kind: "answer"; value: T } | HostQueryFailure {
  switch (outcome.kind) {
    case "response":
      if (outcome.body === null) {
        return {
          kind: "unreadable-answer",
          detail: `The answer is over ${opts.maxAnswerBytes} bytes; it was not read.`,
        };
      }
      return mapHttpResponse(
        { status: outcome.status, body: outcome.body },
        path,
        schema,
        opts,
      );
    case "no-answer":
      return {
        kind: "request-failed",
        exitCode:
          outcome.reason === "refused"
            ? CURL_EXIT.couldNotConnect
            : outcome.reason === "timeout"
              ? CURL_EXIT.timedOut
              : null,
        stderr: outcome.message,
      };
    case "ssh-failed":
      switch (outcome.failure) {
        case "auth":
          return {
            kind: "link-not-installed",
            cause: "key-refused",
            stderr: outcome.stderr,
          };
        case "forwarding-refused":
          return {
            kind: "link-not-installed",
            cause: "port-not-permitted",
            stderr: outcome.stderr,
          };
        case "dns":
        case "unreachable":
        case "timeout":
        case "host-key-mismatch":
        case "disconnected":
        case "unknown":
          return {
            kind: "ssh-failed",
            failure: outcome.failure,
            message: outcome.message,
            stderr: outcome.stderr,
          };
      }
  }
}

/**
 * One HTTP answer from the box, whichever way it was asked: 404 is the route
 * the site's release does not serve, any other status >= 400 a failed request
 * (curl's 22), else the body parsed.
 */
function mapHttpResponse<T>(
  { status, body }: { status: number; body: string },
  path: string,
  schema: z.ZodType<T>,
  opts: HostQueryOptions,
): { kind: "answer"; value: T } | HostQueryFailure {
  if (status === 404) return { kind: "route-missing", path };
  if (status >= 400) {
    return {
      kind: "request-failed",
      exitCode: CURL_EXIT.httpError,
      stderr: `HTTP ${status}: ${body.slice(0, ANSWER_HEAD_CHARS)}`,
    };
  }
  return parseAnswerBody(body, schema, opts);
}

/**
 * An answer's body — refused unread when over `opts.maxAnswerBytes`, else
 * parsed as JSON and then with `schema` — or named unreadable.
 */
export function parseAnswerBody<T>(
  body: string,
  schema: z.ZodType<T>,
  opts: HostQueryOptions = {},
): { kind: "answer"; value: T } | HostQueryFailure {
  if (
    opts.maxAnswerBytes !== undefined &&
    utf8Length(body) > opts.maxAnswerBytes
  ) {
    return {
      kind: "unreadable-answer",
      detail: `The answer is over ${opts.maxAnswerBytes} bytes; it was not read.`,
    };
  }

  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    return {
      kind: "unreadable-answer",
      detail: `Not JSON (${err.message}): ${body.slice(0, ANSWER_HEAD_CHARS)}`,
    };
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    return {
      kind: "unreadable-answer",
      detail: `Not the expected answer: ${parsed.error.issues
        .slice(0, 3)
        .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
        .join("; ")}`,
    };
  }
  return { kind: "answer", value: parsed.data };
}

/**
 * Where a deployment is, and how this computer reaches its gateway — as far
 * as it resolved. `no-link-key` and `unverified` answer without dialing.
 */
export type DeploymentTarget =
  | { kind: "not-found" }
  | { kind: "no-link-key" }
  | { kind: "unverified" }
  | {
      kind: "ready";
      /** The box's link account (`equin-link`), with the link key. */
      target: SshTarget;
      loopbackPort: number;
    }
  // A demo's stand-in: the box is this instance, asked through its own gateway.
  | { kind: "this-instance" };

/** A write asked of this instance's own gateway (the `this-instance` arm). */
export interface ThisInstanceRequest {
  method: "POST";
  /** The JSON body, already serialized; absent for a body-less POST. */
  body?: string;
  /** The answer's deadline, as over the link. */
  maxSeconds: number;
}

/** What asking this instance's own gateway answered. */
export type ThisInstanceResponse =
  | { kind: "response"; status: number; body: string }
  | { kind: "unreachable"; message: string };

/** The effects a query needs, injected so the mapping is testable without a box. */
export interface QueryDeps {
  resolveDeployment: (deploymentId: string) => Promise<DeploymentTarget>;
  /** One request over the link to the box gateway's `loopbackPort`. */
  requestOverLink: (
    target: SshTarget,
    loopbackPort: number,
    request: LinkRequest,
  ) => Promise<LinkRequestOutcome>;
  /**
   * `path` on this instance's own gateway (the `this-instance` arm): a GET,
   * or the write `request` describes.
   */
  fetchThisInstance: (
    path: string,
    request?: ThisInstanceRequest,
  ) => Promise<ThisInstanceResponse>;
}

/** The `this-instance` arm: one gateway hop, mapped like the link's answer. */
export function mapThisInstanceAnswer<T>(
  response: ThisInstanceResponse,
  path: string,
  schema: z.ZodType<T>,
  opts: HostQueryOptions = {},
): { kind: "answer"; value: T } | HostQueryFailure {
  if (response.kind === "unreachable") {
    return {
      kind: "request-failed",
      exitCode: CURL_EXIT.couldNotConnect,
      stderr: response.message,
    };
  }
  return mapHttpResponse(response, path, schema, opts);
}

/** A deployment that did not resolve to a box to ask, as the query's answer. */
function unresolved(
  resolved: Exclude<DeploymentTarget, { kind: "ready" | "this-instance" }>,
): HostQueryAnswer<never> {
  switch (resolved.kind) {
    case "not-found":
    case "unverified":
      return resolved;
    case "no-link-key":
      return { kind: "link-not-installed", cause: "no-key", stderr: "" };
  }
}

export async function queryOverSsh<T>(
  deps: QueryDeps,
  deploymentId: string,
  path: string,
  schema: z.ZodType<T>,
  opts: HostQueryOptions = {},
): Promise<HostQueryAnswer<T>> {
  const request = hostQueryRequest(path, opts);
  const resolved = await deps.resolveDeployment(deploymentId);
  switch (resolved.kind) {
    case "this-instance":
      return mapThisInstanceAnswer(
        await deps.fetchThisInstance(path),
        path,
        schema,
        opts,
      );
    case "ready":
      return mapLinkOutcome(
        await deps.requestOverLink(
          resolved.target,
          resolved.loopbackPort,
          request,
        ),
        path,
        schema,
        opts,
      );
    case "not-found":
    case "no-link-key":
    case "unverified":
      return unresolved(resolved);
  }
}

/**
 * POST one host-only route of a deployment's box, `body` (when given) as its
 * JSON body, and parse the answer with `schema` — the write sibling of
 * {@link queryOverSsh}: the same target resolution, the same failure union
 * and the same stand-in arm (a POST to this instance's own gateway).
 */
export async function writeOverSsh<T>(
  deps: QueryDeps,
  deploymentId: string,
  path: string,
  body: unknown,
  schema: z.ZodType<T>,
  opts: HostWriteOptions = {},
): Promise<HostQueryAnswer<T>> {
  const json = body === undefined ? undefined : JSON.stringify(body);
  const request = hostWriteRequest(path, json, opts);
  const resolved = await deps.resolveDeployment(deploymentId);
  switch (resolved.kind) {
    case "this-instance":
      return mapThisInstanceAnswer(
        await deps.fetchThisInstance(path, {
          method: "POST",
          maxSeconds: request.answerMs / 1000,
          ...(json === undefined ? {} : { body: json }),
        }),
        path,
        schema,
      );
    case "ready":
      return mapLinkOutcome(
        await deps.requestOverLink(
          resolved.target,
          resolved.loopbackPort,
          request,
        ),
        path,
        schema,
      );
    case "not-found":
    case "no-link-key":
    case "unverified":
      return unresolved(resolved);
  }
}
