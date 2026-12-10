import { z } from "zod";
import { contentItemOfHost } from "@plugins/infra/plugins/namespace/core";
import { jsonResponse } from "@plugins/packages/plugins/floor-compat/core";

/**
 * The header the gateway stamps on every request it proxies to a socket host
 * (HTTP and WebSocket alike), after deleting any value the client sent: the
 * edge's verdict on who is calling. Lowercase here (Fetch `Headers` are
 * case-insensitive); the gateway's Go constant (`principalHeader` in
 * `gateway/principal.go`) is pinned to it by the `principal:header-in-sync`
 * check.
 */
export const PRINCIPAL_HEADER = "x-equin-principal";

/**
 * The values the gateway stamps under {@link PRINCIPAL_HEADER}, one per
 * principal kind. Pinned to the gateway's Go constants (`principalOwner`, …
 * in `gateway/principal.go`) by the `principal:header-in-sync` check: a stamp
 * the hosts do not know reads as anonymous (fail closed).
 */
export const PRINCIPAL_STAMPS = {
  owner: "owner",
  anonymous: "anonymous",
  visitor: "visitor",
  content: "content",
} as const;

/**
 * Who a request is, as the edge decided it. `owner`: the person this instance
 * belongs to — their own pages (same-origin), a typed URL, or a local tool
 * (the CLI, MCP, a script: no browser headers at all) on this machine.
 * `visitor`: anyone who came through a deployed site's public edge (Caddy) —
 * a stranger on the internet, on the site's own origin; never the owner,
 * whatever headers they send. `anonymous`: anyone else — another site, a
 * sibling namespace, an opaque origin, a DNS-rebound host. `content`: a
 * request on the content host, carrying the `item` its origin names
 * (`<item>.content.localhost`) — a content page is one item, never any other.
 * Hosted widens it (a device, an agent, a share link).
 */
export type Principal =
  | { kind: "owner" }
  | { kind: "anonymous" }
  | { kind: "visitor" }
  | { kind: "content"; item: string };

const OWNER: Principal = { kind: "owner" };
const ANONYMOUS: Principal = { kind: "anonymous" };
const VISITOR: Principal = { kind: "visitor" };

/**
 * The principal a request carries. Exactly `owner` → owner; exactly `visitor`
 * → visitor (through a deployed site's public edge — never the owner);
 * exactly `content` → content (a request on the content host,
 * `<item>.content.localhost` — never the owner), its item read off the host
 * the gateway forwarded (`X-Forwarded-Host`, always the gateway's own word: a
 * client's value is overwritten — `gateway/worktree.go`); a `content` stamp
 * whose host names no item is anonymous. Anything else — a missing header
 * included — is anonymous. Fail closed: a request that did not come through
 * the gateway was not vouched for by it.
 */
export function principalOf(req: Request): Principal {
  const stamp = req.headers.get(PRINCIPAL_HEADER);
  if (stamp === PRINCIPAL_STAMPS.owner) return OWNER;
  if (stamp === PRINCIPAL_STAMPS.visitor) return VISITOR;
  if (stamp === PRINCIPAL_STAMPS.content) {
    const host = req.headers.get("x-forwarded-host");
    const item = host === null ? null : contentItemOfHost(host);
    return item === null ? ANONYMOUS : { kind: "content", item };
  }
  return ANONYMOUS;
}

/**
 * Who may call a route. `"owner"` is the default — never written in a
 * declaration, it is what an endpoint without `access` is. `{ public }` lets
 * an anonymous caller in, and says why (the reason is what a reviewer reads):
 * `defineEndpoint({ …, access: { public: "<reason>" } })`. `{ visitor }`
 * serves the owner and a deployed site's visitors (anyone through its public
 * edge), never a foreign page: what every page of a deployed site boots and
 * reports through (the live-state read and socket, the log sink, served
 * assets) — not a cross-site reader of the owner's own machine. `{ content }`
 * serves the route ONLY on the content host (`<item>.content.localhost`), to
 * untrusted content framed off the app origin — `item` names the route param
 * whose value (after `itemPrefix`) is the content's origin key (one origin per
 * piece of content); the gate serves a content page only its own item.
 */
export type EndpointAccess =
  | "owner"
  | { public: string }
  | VisitorAccess
  | { content: string; item: string; itemPrefix?: string };

/**
 * The one opt-in that serves a deployed site's visitors as well as the owner,
 * with why: an endpoint's, a socket's (`SocketAccess`) and a live resource's
 * (`liveValue`'s `access`; a `liveCollection` takes none) — each owner-only without it.
 */
export type VisitorAccess = { visitor: string };

/**
 * Whether a caller may reach a route of this access — the one rule every
 * host's gate (HTTP routes and WebSocket upgrades alike) applies. A content
 * route's refusal of the owner is a distinct answer, left to the gate.
 */
export function admits(access: EndpointAccess, caller: Principal): boolean {
  if (access === "owner") return caller.kind === "owner";
  if ("public" in access) return true;
  if ("visitor" in access) {
    return caller.kind === "owner" || caller.kind === "visitor";
  }
  return caller.kind === "content";
}

const REFUSED_STATUS = 403;

const refusedBody = z.object({
  reason: z.literal("cross-site-refused"),
  route: z.string(),
  message: z.string(),
});

/** The sentence a refused caller reads — the gateway's own, word for word. */
export const CROSS_SITE_REFUSED_MESSAGE =
  "A request from another site is not the owner; equin refused it before it ran.";

/**
 * `403 { reason: "cross-site-refused", route, message }` — the same body the
 * gateway answers its own refusals with (`writeCrossSiteRefusal`).
 */
export function crossSiteRefusedResponse(route: string): Response {
  return jsonResponse(
    {
      reason: "cross-site-refused",
      route,
      message: CROSS_SITE_REFUSED_MESSAGE,
    } satisfies z.infer<typeof refusedBody>,
    { status: REFUSED_STATUS },
  );
}

/**
 * The sentence an app-origin caller of a content route reads: where the route
 * answers instead — the exact URL when the gate could derive it (the request's
 * namespace host and the route's item param), else the host pattern.
 */
export function contentOnlyMessage(contentUrl: string | null): string {
  const head =
    "This route serves untrusted content; it answers only on its content host, never on an app origin.";
  return contentUrl === null
    ? `${head} Load it on <item>.content.localhost/<namespace>/… instead.`
    : `${head} Load it at ${contentUrl}`;
}

/**
 * `403 { reason: "content-only", route, url, message }` — a content route
 * asked for on an app origin, where its document would run as the owner.
 * `url` is the same request on its content host (null when the request's
 * host names no namespace, e.g. a local tool on the raw socket).
 */
export function contentOnlyResponse(
  route: string,
  contentUrl: string | null,
): Response {
  return jsonResponse(
    {
      reason: "content-only",
      route,
      url: contentUrl,
      message: contentOnlyMessage(contentUrl),
    },
    { status: REFUSED_STATUS },
  );
}

/**
 * `403 { reason: "content-other-item", route, message }` — a content page
 * asking for another item's content route: each item is its own origin, so
 * one piece of content never reads another's files.
 */
export function contentOtherItemResponse(route: string): Response {
  return jsonResponse(
    {
      reason: "content-other-item",
      route,
      message:
        "A content page is served only its own item's content routes; this request names another item.",
    },
    { status: REFUSED_STATUS },
  );
}

/** Whether a response's status and parsed body are the cross-site refusal. */
export function isCrossSiteRefusal(status: number, body: unknown): boolean {
  return status === REFUSED_STATUS && refusedBody.safeParse(body).success;
}

/**
 * Whether a browser sent this request at all — any browser, the owner's own
 * page included. Browsers always send `Sec-Fetch-*` (and `Origin` on a
 * write) and cannot suppress them; a local tool sends none. For the rare route
 * no page may read even as the owner (a response carrying secret values):
 * that is a narrower rule than the principal, and it lives here so the request
 * headers it reads are read in one place (`principal/no-origin-header-read`).
 */
export function isBrowserRequest(req: Request): boolean {
  for (const name of req.headers.keys()) {
    const lower = name.toLowerCase();
    if (lower === "origin" || lower.startsWith("sec-fetch-")) return true;
  }
  return false;
}

/**
 * Whether a request was sent by a browser page or by a tool (`curl`, a script,
 * the CLI, a backend). A browser adds `Sec-Fetch-Site` to every request and a
 * page's script cannot set or change it; a tool sends no `Sec-Fetch-Site` and
 * no `Origin`. Main's write gate reads it to tell your browser from an agent's
 * shell (`infra/endpoints` → `agentWriteGate`; design:
 * `research/2026-11-27-global-main-write-gate-privileged-access.md`).
 *
 * Read from the request as-is, not from a gateway stamp: the gateway could
 * only re-read the same client-sent header, so a stamp would add a hop and no
 * proof. It lives beside {@link isBrowserRequest} so the request headers are
 * read in one place (`principal/no-origin-header-read`). A tool that DELIBERATELY sends `Sec-Fetch-Site` passes for a browser —
 * the accepted limit (the same bar as an agent editing files directly). A
 * cross-site browser request never gets here as the owner: the gateway stamps
 * it anonymous and the principal gate refuses it first.
 *
 * - `browser` — `Sec-Fetch-Site` present (any value).
 * - `tool` — neither `Sec-Fetch-Site` nor `Origin`.
 * - `unknown` — an `Origin` without `Sec-Fetch-Site`: a browser too old to
 *   send fetch metadata, or a tool sending an `Origin`. Not a tool for sure,
 *   not a browser for sure; the gate lists it apart.
 */
export type WriteCaller = "browser" | "tool" | "unknown";

export function writeCallerOf(req: Request): WriteCaller {
  if (req.headers.has("sec-fetch-site")) return "browser";
  if (req.headers.has("origin")) return "unknown";
  return "tool";
}
