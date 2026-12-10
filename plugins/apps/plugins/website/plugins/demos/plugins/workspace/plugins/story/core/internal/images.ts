import type {
  ImageGenFixture,
  ImageGenFixtureSend,
} from "@plugins/media/plugins/image-gen/plugins/fixtures/core";
import {
  igcIdKind,
  igrIdKind,
  imgIdKind,
} from "@plugins/media/plugins/image-gen/plugins/images/core";
import { conversationId, HOUR, MIN, storyByKey } from "./stories";

// Demo's Image Studio: pictures for the rest of the story — the Lisbon trip
// (a poster, iterated twice from the picture before), a sketch of a café in
// Paris (Demo's city) made by both Google models side by side, the piano by
// the window (Piano practice), a map of Tokyo (the next trip) — and the
// recipes agent's photos of two family dishes, made with its generate_image
// tool in its conversation (its transcript shows the calls, `./transcripts`).
// Every picture was really generated with these prompts, models and sizes on
// 2026-12-10 (Google's models only: Nano Banana 3 and Nano Banana Pro; the
// cost is what each request billed), then downscaled to at most 1024 px
// (JPEG, quality 82) into the demo's `data/images/`. Written by the seed
// through image-gen's fixture writer (`writeImageGenFixture`).

const DAY = 24 * HOUR;

/** `<prefix>-<stamp>-demo<NN>`, a real id of the kind (the stamp every seeded id shares). */
const stamp = (n: number) => `1760000000-demo${String(n).padStart(2, "0")}`;
const request = (n: number) => igrIdKind.parse(`igr-${stamp(n)}`);
const image = (n: number) => imgIdKind.parse(`img-${stamp(n)}`);

const NANO_BANANA_3 = "google/gemini-nano-banana-3";
const NANO_BANANA_PRO = "google/gemini-3-pro-image";

const RECIPES = conversationId(storyByKey("recipes"));

/** The recipes agent's two generate_image calls, in its transcript's order. */
export const RECIPES_IMAGE_REQUESTS = [request(8), request(9)] as const;

const PARIS_PROMPT =
  "Ink and watercolour sketch of a Paris café terrace in the Marais on a spring morning: small round tables, wicker chairs, a waiter with a tray, a bicycle against a lamp post, loose lines and soft washes on cream paper";

const SENDS: readonly ImageGenFixtureSend[] = [
  {
    prompt:
      "Cozy illustration of an upright piano by a tall Parisian window, an open book of Chopin nocturnes on the stand, a cup of tea and a pencil on the lid, late afternoon light, soft gouache style",
    sentAgoMs: 5 * DAY + 3 * HOUR,
    by: { kind: "studio" },
    variants: [
      {
        requestId: request(1),
        model: NANO_BANANA_3,
        size: "1:1",
        costUsd: 0.0798375,
        durationMs: 9_600,
        images: [
          { id: image(1), dataPath: "images/piano-window-1.jpg" },
          { id: image(2), dataPath: "images/piano-window-2.jpg" },
        ],
      },
    ],
  },
  {
    prompt:
      "Vintage travel poster of Lisbon: a yellow tram climbing a steep cobbled street in Alfama, terracotta rooftops and the river Tagus behind, warm afternoon light, flat screen-printed colours, the word LISBON in bold art-deco letters at the top",
    sentAgoMs: 3 * DAY + 40 * MIN,
    by: { kind: "studio" },
    variants: [
      {
        requestId: request(2),
        model: NANO_BANANA_PRO,
        size: "3:4",
        costUsd: 0.139352,
        durationMs: 13_978,
        images: [{ id: image(3), dataPath: "images/lisbon-poster.jpg" }],
      },
    ],
  },
  // Two iterations, each from the picture before (its reference).
  {
    prompt:
      "The same Lisbon poster at dusk: the sky deep orange and violet, the tram's lamp and the street lamps lit, windows glowing, same flat screen-printed style and the LISBON title kept",
    sentAgoMs: 3 * DAY + 32 * MIN,
    by: { kind: "studio" },
    references: [image(3)],
    variants: [
      {
        requestId: request(3),
        model: NANO_BANANA_3,
        size: "3:4",
        costUsd: 0.0420255,
        durationMs: 11_559,
        images: [{ id: image(4), dataPath: "images/lisbon-dusk.jpg" }],
      },
    ],
  },
  {
    prompt:
      'Keep this dusk Lisbon poster, but add a small line under the title reading "Spring trip" in the same art-deco lettering, and a pastel de nata on a café table in the bottom corner',
    sentAgoMs: 3 * DAY + 25 * MIN,
    by: { kind: "studio" },
    references: [image(4)],
    variants: [
      {
        requestId: request(4),
        model: NANO_BANANA_3,
        size: "3:4",
        costUsd: 0.0460065,
        durationMs: 12_596,
        images: [{ id: image(5), dataPath: "images/lisbon-spring-trip.jpg" }],
      },
    ],
  },
  {
    prompt:
      "Hand-drawn illustrated map of Tokyo neighbourhoods to visit: Asakusa with its temple gate, Shibuya crossing, Shimokitazawa's little shops, Yanaka cemetery path, a ramen bowl and a train line connecting them, pastel colours on paper",
    sentAgoMs: 2 * DAY + 5 * HOUR,
    by: { kind: "studio" },
    variants: [
      {
        requestId: request(5),
        model: NANO_BANANA_3,
        size: "16:9",
        costUsd: 0.0475125,
        durationMs: 12_900,
        images: [{ id: image(6), dataPath: "images/tokyo-map.jpg" }],
      },
    ],
  },
  // One prompt, both Google models side by side: a comparison.
  {
    prompt: PARIS_PROMPT,
    sentAgoMs: 1 * DAY + 2 * HOUR,
    by: { kind: "studio" },
    comparisonId: igcIdKind.parse(`igc-${stamp(1)}`),
    variants: [
      {
        requestId: request(6),
        model: NANO_BANANA_3,
        size: "4:3",
        costUsd: 0.038448,
        durationMs: 8_800,
        images: [
          { id: image(7), dataPath: "images/paris-cafe-nano-banana-3.jpg" },
        ],
      },
      {
        requestId: request(7),
        model: NANO_BANANA_PRO,
        size: "4:3",
        costUsd: 0.137914,
        durationMs: 13_600,
        images: [
          { id: image(8), dataPath: "images/paris-cafe-nano-banana-pro.jpg" },
        ],
      },
    ],
  },
  // The recipes agent, early in its session: photos of the two family dishes
  // no photo library has.
  {
    prompt:
      "Overhead photo of a family ratatouille in a black cast-iron pan on a wooden kitchen table, slices of courgette, aubergine and tomato in a spiral, fresh basil, natural window light, for a recipe card",
    sentAgoMs: 64 * MIN,
    by: { kind: "agent", conversationId: RECIPES },
    variants: [
      {
        requestId: RECIPES_IMAGE_REQUESTS[0],
        model: NANO_BANANA_3,
        size: "4:3",
        costUsd: 0.0879765,
        durationMs: 13_500,
        images: [
          { id: image(9), dataPath: "images/ratatouille-1.jpg" },
          { id: image(10), dataPath: "images/ratatouille-2.jpg" },
        ],
      },
    ],
  },
  {
    prompt:
      "Photo of a slice of lemon tart on a linen napkin, glossy lemon curd, a dusting of icing sugar, a fork and a lemon half beside it, soft natural light from the side, for a recipe card",
    sentAgoMs: 63 * MIN,
    by: { kind: "agent", conversationId: RECIPES },
    variants: [
      {
        requestId: RECIPES_IMAGE_REQUESTS[1],
        model: NANO_BANANA_3,
        size: "4:3",
        costUsd: 0.0427245,
        durationMs: 9_900,
        images: [{ id: image(11), dataPath: "images/lemon-tart.jpg" }],
      },
    ],
  },
];

/** Demo's generated images, as image-gen's fixture writer takes them. */
export const DEMO_IMAGES: ImageGenFixture = { sends: SENDS };

/**
 * A recipes-agent request's `generate_image` input, as its transcript gives
 * the call: the send's own prompt, model, size and count.
 */
export function recipesImageCall(requestId: string): {
  prompt: string;
  model: string;
  size: string;
  count: number;
} {
  for (const send of SENDS) {
    const variant = send.variants.find((v) => v.requestId === requestId);
    if (variant === undefined) continue;
    if (send.by.kind !== "agent" || send.by.conversationId !== RECIPES)
      throw new Error(
        `[demo] image request ${requestId} is not the recipes agent's`,
      );
    return {
      prompt: send.prompt,
      model: variant.model,
      size: variant.size,
      count: variant.images.length,
    };
  }
  throw new Error(`[demo] no demo image request ${requestId}`);
}
