import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";

export {
  hostOnlyQueryOverSsh,
  hostOnlyWriteOverSsh,
  markServerBoxIsThisInstance,
  standInServerIds,
  withBoxSshSession,
} from "./internal/host-query";
export { deployHostStandIns } from "./internal/tables";
export type {
  HostQueryAnswer,
  HostQueryOptions,
  HostWriteOptions,
} from "./internal/query-over-ssh";

export default {
  description:
    "hostOnlyQueryOverSsh(deploymentId, path, schema, { maxAnswerBytes? }): resolves a deployment's server and its link target (the box's equin-link account with the link key and the pinned host key — never the deploy key), sends one GET of a host-only route to the install's gateway on its loopback port over a one-shot forward (two SSH sessions at most), refuses an answer over maxAnswerBytes unread, and answers the parsed answer, which of the link, SSH, the request or the answer failed (link-not-installed: deploy the site once), or not-found. hostOnlyWriteOverSsh(deploymentId, path, body, schema, { maxSeconds? }): the POST sibling — the JSON body as the request's body, never in an argv — with the same resolution, failures and stand-in arm. markServerBoxIsThisInstance(serverId) marks a demo's server whose box is this instance: its host-only routes are answered through this instance's own gateway, no SSH (the same answer cap applies); standInServerIds() lists those servers. withBoxSshSession(fn) runs a plugin's own SSH session to a box under the same two-session cap.",
} satisfies ServerPluginDefinition;
