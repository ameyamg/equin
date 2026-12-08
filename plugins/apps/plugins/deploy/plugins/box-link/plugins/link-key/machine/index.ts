import type { MachinePluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { LinkTransport } from "../server";
import { linkForwardSocketWatcher, sshLinkTransport } from "./internal/request";

export { verifyLinkAccess } from "./internal/verify";
export type { LinkAccessVerdict } from "./internal/verify";

export default {
  description:
    "The link's transport on this computer: provides LinkTransport — one HTTP request over a one-shot forward with the link key (a hermetic ssh -N -L to the box gateway's loopback port, its diagnostics to a log file, sent once its socket appears — the deploy.link-key.forward-socket watcher — then ssh stopped; a refused port, a prohibited forward and a dropped session told apart from ssh's own words). verifyLinkAccess(target, ports) is converge's check from this computer: a stdio forward to each permitted port opens; a command, a forward to sshd's port and a permitted port spelled localhost are refused.",
  register: [linkForwardSocketWatcher],
  contributions: [LinkTransport.provide(sshLinkTransport)],
} satisfies MachinePluginDefinition;
