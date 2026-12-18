import { defineDataDir } from "@plugins/infra/plugins/paths/core";

/**
 * The speech host's Unix sockets: one `<backend pid>-<env key>.sock` per
 * host a backend runs (`machine/internal/host.ts`). A socket means nothing once its
 * process is gone, and the next session starts the host again.
 */
export const speechHostDir = defineDataDir({
  kind: "services",
  name: "speech-host",
  owner: "media/speech",
  description:
    "The local speech host's Unix sockets, one per backend running it — the on-device transcription process voice input streams to",
  reclaim: { kind: "restart" },
});

export default [speechHostDir];
