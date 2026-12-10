import type { MachinePluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { SPEECH_WS_PATH } from "../core";
import { speechHostDaemon, stopSpeechHost } from "./internal/host";
import { speechRelay } from "./internal/relay";

export default {
  description:
    "The speech host, backend half: relays each speech session's socket (SPEECH_WS_PATH) to this backend's Python speech host over its Unix socket, starting the host on a session's first open once the engine's dependencies are installed — never installing them itself (a missing one answers needs-setup). The host exits 10 min after its last session.",
  register: [speechHostDaemon],
  wsRoutes: {
    [SPEECH_WS_PATH]: speechRelay,
  },
  onShutdown: stopSpeechHost,
} satisfies MachinePluginDefinition;
