import { expect, test } from "bun:test";
import {
  ImageProviderIdSchema,
  imageModelId,
  type ImageModel,
} from "@plugins/media/plugins/image-gen/plugins/providers/core";
import {
  fitPairs,
  menuStateOf,
  pickOnly,
  pickOnlyQuality,
  toggleModel,
  toggleQuality,
} from "./selection";

const usd = { square: 0.04, landscape: 0.04, portrait: 0.04 };
function model(key: string, qualities: boolean): ImageModel {
  const provider = ImageProviderIdSchema.parse("p");
  return {
    key,
    label: key,
    family: "F",
    mark: { emoji: "🧪", short: "1" },
    description: "",
    sizes: {
      square: { width: 1, height: 1 },
      landscape: { width: 2, height: 1 },
      portrait: { width: 1, height: 2 },
    },
    pricing: qualities
      ? {
          kind: "by-quality",
          usdPerImage: { low: usd, medium: usd, high: usd },
        }
      : { kind: "flat", usdPerImage: usd },
    maxCount: 4,
    maxReferences: 0,
    transparency: false,
    id: imageModelId(provider, key),
    provider,
  };
}
const nb = model("nb", false);
const gpt = model("gpt", true);
const offered = [nb, gpt];

test("a stored selection keeps what the offered models make, else the default at its default quality", () => {
  expect(
    fitPairs(
      [
        { modelId: "p/nb", quality: null },
        { modelId: "p/gone", quality: null },
        { modelId: "p/gpt", quality: "high" },
        { modelId: "p/gpt", quality: "high" },
        { modelId: "p/nb", quality: "low" },
      ],
      offered,
      nb,
    ),
  ).toEqual([
    { modelId: "p/nb", quality: null },
    { modelId: "p/gpt", quality: "high" },
  ]);
  expect(fitPairs([], offered, gpt)).toEqual([
    { modelId: "p/gpt", quality: "medium" },
  ]);
  expect(fitPairs([], [], null)).toEqual([]);
});

test("the menu: a row picks its model alone, a box adds it, a quality box ticks and picks", () => {
  let s = menuStateOf([{ modelId: "p/nb", quality: null }], offered);
  expect(s.qualities).toEqual({ "p/gpt": ["medium"] });
  s = toggleModel(s, "p/gpt");
  expect(s.pairs).toEqual([
    { modelId: "p/nb", quality: null },
    { modelId: "p/gpt", quality: "medium" },
  ]);
  s = toggleQuality(s, "p/gpt", "high");
  s = toggleQuality(s, "p/gpt", "low");
  expect(s.pairs.map((p) => p.quality)).toEqual([
    null,
    "low",
    "medium",
    "high",
  ]);
  // The last quality of a model stays ticked; the last model stays picked.
  s = toggleModel(s, "p/nb");
  s = pickOnlyQuality(s, "p/gpt", "low");
  expect(s.pairs).toEqual([{ modelId: "p/gpt", quality: "low" }]);
  expect(toggleQuality(s, "p/gpt", "low")).toBe(s);
  expect(toggleModel(s, "p/gpt")).toBe(s);
  // A quality model unpicked keeps its ticked qualities for its next pick.
  s = toggleQuality(s, "p/gpt", "high");
  s = pickOnly(s, "p/nb");
  expect(s.pairs).toEqual([{ modelId: "p/nb", quality: null }]);
  s = pickOnly(s, "p/gpt");
  expect(s.pairs.map((p) => p.quality)).toEqual(["low", "high"]);
});
