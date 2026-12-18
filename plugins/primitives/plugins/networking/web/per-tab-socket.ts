/**
 * What a per-tab socket hook (`useReconnectingWebSocket`, `useOneShotWebSocket`)
 * answers. A per-tab socket is opened by URL, so only a transport whose paths
 * a URL reaches (`servesUrls`: the page's own server) carries one. Under any
 * other (an in-browser server: the demo) the hook mounts, opens nothing and
 * answers `unavailable` — a state the caller draws ("not available here"),
 * never a throw a feature mounted in a scope has to remember to avoid.
 */
export type PerTabSocket<H> =
  | { readonly kind: "unavailable" }
  | {
      readonly kind: "available";
      /** The open socket's handle; null while none is open. */
      readonly handle: { readonly current: H | null };
    };

export const UNAVAILABLE_SOCKET = { kind: "unavailable" } as const;
