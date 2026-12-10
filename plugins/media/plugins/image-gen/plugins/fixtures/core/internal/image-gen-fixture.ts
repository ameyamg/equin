import type {
  AspectRatio,
  Quality,
} from "@plugins/media/plugins/image-gen/plugins/providers/core";

/**
 * Some generated images in the images plugin's own terms: sends (a prompt
 * over one or more (model, settings) variants — several are one comparison),
 * each variant a request with the images it made. Every id is the caller's
 * and a real id of its kind (`igr-…`, `img-…`, `igc-…`); times count back
 * from when the fixture is written. A pure description: written by the
 * server's `writeImageGenFixture`, which derives every row from it through
 * the images plugin's record path.
 */
export interface ImageGenFixture {
  /** Oldest first is not required: each send says when it was made. */
  sends: readonly ImageGenFixtureSend[];
}

export interface ImageGenFixtureSend {
  prompt: string;
  /** How long before the write it was sent, in ms. */
  sentAgoMs: number;
  /**
   * Who sent it: the Studio's prompt bar (`studio`), or an agent's
   * `generate_image` call in its conversation (`agent` — the origin rule
   * decides, as for a live call: `studio` when that conversation already
   * holds a Studio request).
   */
  by: { kind: "studio" } | { kind: "agent"; conversationId: string };
  /** Required exactly when there are several variants: the comparison's `igc-…`. */
  comparisonId?: string;
  /** Images (`img-…`) of earlier sends it starts from — an iteration on them. */
  references?: readonly string[];
  /** At least one; several are one comparison, in the order sent. */
  variants: readonly ImageGenFixtureVariant[];
}

export interface ImageGenFixtureVariant {
  /** The request's `igr-…`. */
  requestId: string;
  /** `<provider>/<key>`: a model the host's catalog lists, or the write is refused. */
  model: string;
  size: AspectRatio;
  /** For a model with a quality knob; omitted: its default. */
  quality?: Quality;
  /** What the provider billed for the whole request. */
  costUsd: number;
  /** How long it took. */
  durationMs: number;
  /** At least one, in batch order: the request's count. */
  images: readonly ImageGenFixtureImage[];
}

export interface ImageGenFixtureImage {
  /** The image's `img-…`. */
  id: string;
  /** Its file, read by the writer's `readData` (a PNG, JPEG or WebP). */
  dataPath: string;
  /** The prompt the model said it used, when it rewrote the one given. */
  revisedPrompt?: string;
}
