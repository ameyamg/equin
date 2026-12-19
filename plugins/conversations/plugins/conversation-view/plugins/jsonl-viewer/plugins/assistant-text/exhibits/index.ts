import { appExhibit } from "@plugins/plugin-meta/plugins/exhibits/core";

// A long reply streamed into the real streaming prose (no conversation, no
// agent): `e2e/streaming-cost.ts` measures what each pushed chunk costs the
// page as the reply grows.
export default [
  appExhibit({
    id: "assistant-text/streaming-reply",
    label: "Agent reply being written (long)",
    widths: [720],
    load: () => import("./internal/streaming-reply"),
  }),
];
