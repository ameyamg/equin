import { isHeldAnswer } from "@plugins/infra/plugins/health/plugins/backend-held/core";

/**
 * What the boot snapshot request got back, told from its status and headers
 * (and, for a proxy's status, whether its body says anything); the endpoint's
 * codec reads equin's own answers:
 *
 * - `held` — the gateway's hold (503 marked `X-Equin-Held`): the page goes to
 *   the held page.
 * - `not-answering` — no equin server answered: the request got no answer at
 *   all (the browser's fetch `TypeError`: the box down, the network gone), or
 *   a proxy in front answered for it with nothing of equin's (Cloudflare's
 *   52x page, Caddy's empty 5xx). Waited out, never reported.
 * - `answered` — anything else is equin's own answer, read by the codec: a
 *   2xx it cannot decode or a refusal stays a loud failure.
 */
export type SnapshotReply =
  | { kind: "held" }
  | { kind: "not-answering"; why: string }
  | { kind: "answered"; res: Response };

/**
 * Cloudflare's own answers for an origin it could not get one from: down
 * (521), timed out connecting (522), unreachable (523), slow to answer (524) —
 * a box rebooting behind the edge. Its HTML page, never equin's.
 */
const EDGE_NO_ORIGIN: ReadonlySet<number> = new Set([521, 522, 523, 524]);

/**
 * A proxy's "the server behind me did not answer", when it says nothing else:
 * Caddy at a deployed box's edge answers an empty 502 / 503 / 504 while the
 * gateway is down. The gateway's own refusals carry its words ("backend
 * unavailable: …", a boot that failed) and the hold carries `X-Equin-Held`:
 * those are equin's answers, read and reported as such.
 */
const PROXY_NO_UPSTREAM: ReadonlySet<number> = new Set([502, 503, 504]);

/** Reads one snapshot request's outcome (see {@link SnapshotReply}). */
export async function readSnapshotReply(
  request: Promise<Response>,
): Promise<SnapshotReply> {
  let res: Response;
  try {
    res = await request;
  } catch (err) {
    // fetch's one rejection for a request that got no answer (the page
    // transport's FetchRequestError and the endpoints' EndpointNetworkError
    // are TypeErrors too). Anything else is a bug, thrown.
    if (err instanceof TypeError)
      return { kind: "not-answering", why: err.message };
    throw err;
  }
  if (isHeldAnswer(res)) return { kind: "held" };
  if (!EDGE_NO_ORIGIN.has(res.status) && !PROXY_NO_UPSTREAM.has(res.status))
    return { kind: "answered", res };
  // A proxy status: whose answer it is is in the body.
  let body: string;
  try {
    body = await res.text();
  } catch (err) {
    // The body stream broke (the browser's TypeError): no answer either.
    if (err instanceof TypeError)
      return { kind: "not-answering", why: `HTTP ${res.status}, body lost` };
    throw err;
  }
  if (EDGE_NO_ORIGIN.has(res.status) || body.trim() === "")
    return { kind: "not-answering", why: `HTTP ${res.status}` };
  // The body was read to tell; the codec reads the same answer again.
  return {
    kind: "answered",
    res: new Response(body, {
      status: res.status,
      statusText: res.statusText,
      headers: res.headers,
    }),
  };
}
