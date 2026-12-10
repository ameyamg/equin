import { wallNow } from "@plugins/packages/plugins/deadline/core";
import { readImageSize } from "@plugins/packages/plugins/image-size/core";
import {
  formatGenerateImageAnswer,
  igcIdKind,
  igrIdKind,
  imgIdKind,
  type ImageRequestId,
} from "@plugins/media/plugins/image-gen/plugins/images/core";
import {
  generateImageAnswerOf,
  recordImageRequests,
  requestModel,
  type RecordedVariant,
} from "@plugins/media/plugins/image-gen/plugins/images/server";
import type {
  ImageGenFixture,
  ImageGenFixtureSend,
  ImageGenFixtureVariant,
} from "../../core";

export interface WriteImageGenFixtureOptions {
  /** The bytes of an image's `dataPath` (the caller's data folder). */
  readData: (dataPath: string) => Uint8Array;
  /** The instant `sentAgoMs` counts back from (default: now). */
  now?: number;
}

/** What a write answers: per request, the generate_image summary an agent's call read. */
export interface ImageGenFixtureWrite {
  /**
   * By request id, for every request an agent sent: the text `generate_image`
   * answers after its image blocks (`formatGenerateImageAnswer`), its
   * attachment routes and files those of the rows just written.
   */
  toolAnswers: ReadonlyMap<ImageRequestId, string>;
}

const MIME_BY_EXT: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

/**
 * Write `fixture` through the images plugin's record path
 * (`recordImageRequests`): for each send, oldest first, the checks, budget
 * reservation, origin rule and pending rows of a live send at its own time
 * under the fixture's ids, then each request settled with its images — read
 * by `readData`, their pixel size from the file — as a provider's answer:
 * attachments linked, rows ready, its cost, an agent's conversation
 * attachments. Answers the summary each agent request's call would have
 * read ({@link ImageGenFixtureWrite}). Derives nothing else.
 */
export async function writeImageGenFixture(
  fixture: ImageGenFixture,
  opts: WriteImageGenFixtureOptions,
): Promise<ImageGenFixtureWrite> {
  const now = opts.now ?? wallNow("human-time");
  const toolAnswers = new Map<ImageRequestId, string>();
  // Oldest first: a reference names an image of an earlier send.
  const sends = [...fixture.sends].sort((a, b) => b.sentAgoMs - a.sentAgoMs);
  for (const send of sends) {
    const [first, ...rest] = send.variants.map((v) =>
      recordedVariant(v, opts.readData),
    );
    if (first === undefined)
      throw new Error(
        `[image-gen fixture] the send "${send.prompt}" has no variant`,
      );
    const outcomes = await recordImageRequests({
      prompt: send.prompt,
      references: (send.references ?? []).map((id) => ({
        kind: "image" as const,
        id: imgIdKind.parse(id),
      })),
      caller:
        send.by.kind === "studio"
          ? { kind: "studio", conversationId: null }
          : { kind: "tool", conversationId: send.by.conversationId },
      sentAt: new Date(now - send.sentAgoMs),
      comparisonId: comparisonIdOf(send),
      variants: [first, ...rest],
    });
    if (send.by.kind !== "agent") continue;
    for (const outcome of outcomes) {
      const answer = await generateImageAnswerOf(
        outcome,
        requestModel(outcome.request.model).label,
      );
      toolAnswers.set(
        igrIdKind.parse(outcome.request.id),
        formatGenerateImageAnswer(answer),
      );
    }
  }
  return { toolAnswers };
}

function comparisonIdOf(send: ImageGenFixtureSend) {
  return send.comparisonId === undefined
    ? null
    : igcIdKind.parse(send.comparisonId);
}

function recordedVariant(
  variant: ImageGenFixtureVariant,
  readData: (dataPath: string) => Uint8Array,
): RecordedVariant {
  return {
    requestId: igrIdKind.parse(variant.requestId),
    model: variant.model,
    settings: {
      size: variant.size,
      ...(variant.quality === undefined ? {} : { quality: variant.quality }),
    },
    costUsd: variant.costUsd,
    durationMs: variant.durationMs,
    images: variant.images.map((image) => {
      const ext = image.dataPath.slice(image.dataPath.lastIndexOf(".") + 1);
      const mime = MIME_BY_EXT[ext.toLowerCase()];
      if (mime === undefined)
        throw new Error(
          `[image-gen fixture] ${image.dataPath}: not a PNG, JPEG or WebP file`,
        );
      const bytes = readData(image.dataPath);
      const size = readImageSize(bytes);
      if (size.kind !== "size")
        throw new Error(
          `[image-gen fixture] cannot read the size of ${image.dataPath} (${size.kind})`,
        );
      return {
        id: imgIdKind.parse(image.id),
        bytes,
        mime,
        width: size.size.width,
        height: size.size.height,
        revisedPrompt: image.revisedPrompt ?? null,
      };
    }),
  };
}
