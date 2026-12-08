import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";

export { ensureLinkKey, readLinkKey } from "./internal/link-key";
export { linkSshTarget, resolveLinkTarget } from "./internal/link-target";
export type { LinkTargetResult } from "./internal/link-target";
export { LinkTransport, requestOverLink } from "./internal/transport";
export type {
  LinkRequest,
  LinkRequestOutcome,
  LinkTransportImpl,
} from "./internal/transport";

export default {
  description:
    "Each server's link key (an instance-scoped, main-only secret — a forward reaches the gateway's loopback port, where an unforwarded request is the owner): readLinkKey(serverId) answers set or missing; ensureLinkKey(serverId) mints the pair on first use — converge's call, the only writer. resolveLinkTarget(serverId) builds the SSH target of the box's equin-link account (address, pinned host key, link key) or says why it cannot (no-link-key: deploy once; unverified; not-found), for the box link's tunnels and host-query alike. requestOverLink(target, port, request) sends one HTTP request to the box gateway's loopback port through the LinkTransport host service (the machine half provides it) and answers the response, no answer (refused / timeout / closed) or the classified ssh failure.",
} satisfies ServerPluginDefinition;
