import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";

export {
  writeImageGenFixture,
  type ImageGenFixtureWrite,
  type WriteImageGenFixtureOptions,
} from "./internal/write-images";

export default {
  description:
    "Image generation fixtures, server half: writeImageGenFixture writes an ImageGenFixture through the images plugin's record path (recordImageRequests) — each send's model, settings and fit checked, its references and conversation, the budget reservation and origin rule, the pending rows and expiry at the send's own time under the fixture's ids, then each request settled with its images as a provider's answer (attachments linked, rows ready, cost, the conversation's attachments) — the files read by the caller's readData; it answers, per request, the generate_image summary its agent call would have read (generateImageAnswerOf), for a transcript. Derives nothing else.",
} satisfies ServerPluginDefinition;
