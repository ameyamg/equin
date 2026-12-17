import { appExhibit } from "@plugins/plugin-meta/plugins/exhibits/core";

// An app exhibit: voice mode over a SCRIPTED reply (no conversation, no
// agent) — the speech host is this machine's, opened by the Turn on press.
// The e2e `voice-mode/e2e/scripted-reply.ts` drives it with the host stubbed.
export default [
  appExhibit({
    id: "voice-mode/scripted",
    label: "Voice mode (scripted reply)",
    widths: [720],
    load: () => import("./internal/scripted"),
  }),
];
