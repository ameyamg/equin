import { expect, test } from "bun:test";
import {
  ImageProviderIdSchema,
  imageModelId,
  type ImageModel,
} from "@plugins/media/plugins/image-gen/plugins/providers/core";
import { modelListLines } from "./model-list";

function model(provider: string, key: string, family: string): ImageModel {
  const id = ImageProviderIdSchema.parse(provider);
  return {
    key,
    label: key === "nb" ? "Nano Banana 3" : "FLUX 3",
    mark: { emoji: "🧪", short: "1" },
    family,
    description: "D.",
    sizes: {
      square: { width: 1, height: 1 },
      landscape: { width: 2, height: 1 },
      portrait: { width: 1, height: 2 },
    },
    pricing: {
      kind: "flat",
      usdPerImage: { square: 0.04, landscape: 0.04, portrait: 0.04 },
    },
    maxCount: 4,
    maxReferences: 0,
    transparency: false,
    id: imageModelId(id, key),
    provider: id,
  };
}

test("each model is listed under the account that bills it, its maker named when not the account's", () => {
  const lines = modelListLines(
    [
      {
        label: "Google · Gemini API",
        maker: "Google",
        authProviderId: "gemini",
        models: [model("google", "nb", "Google")],
      },
      {
        label: "Runware",
        maker: null,
        authProviderId: "runware",
        models: [
          model("runware", "nb", "Google"),
          model("runware", "flux", "Black Forest Labs"),
        ],
      },
      {
        label: "Test patterns",
        maker: null,
        authProviderId: null,
        models: [model("fake", "flux", "Test")],
      },
    ],
    "google/nb",
    4,
  );
  expect(lines.slice(1).map((l) => l.split(" — ")[0])).toEqual([
    "Billed to the user's Google · Gemini API account:",
    "- `google/nb` (default)",
    "Billed to the user's Runware account:",
    "- `runware/nb`",
    "- `runware/flux`",
    "Test patterns",
    "- `fake/flux`",
  ]);
  expect(lines[2]).toContain("— Nano Banana 3: ");
  expect(lines[4]).toContain("— Nano Banana 3 (by Google): ");
  expect(lines[5]).toContain("— FLUX 3 (by Black Forest Labs): ");
});

test("no provider: says none is installed", () => {
  expect(modelListLines([], null, 4)).toEqual(["Models: (none installed)"]);
});
