import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "no-raw-websocket",
    paths: ["machine/internal/relay.ts"],
    kind: "sanctioned",
    reason:
      "A backend-to-host socket, not a browser tab's: the relay dials this backend's speech host over its Unix socket (`ws+unix://`) and passes the page's session through — the page transport's sockets have no Unix-socket form.",
  },
] satisfies Exemptions;
