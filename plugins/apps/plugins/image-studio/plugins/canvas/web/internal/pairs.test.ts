import { expect, test } from "bun:test";
import { selectionLabel, type ModelPair } from "./pairs";

const LABELS: Record<string, string> = {
  "google/nb3": "Nano Banana 3",
  "runware/nb3": "Nano Banana 3",
  "runware/gpt": "GPT Image 2.6",
  "runware/flux": "FLUX 3",
};
const label = (id: string) => LABELS[id] ?? id;
const pair = (modelId: string, quality: ModelPair["quality"] = null) => ({
  modelId,
  quality,
});

test("one pair reads as the model alone, with its quality when it has one", () => {
  expect(selectionLabel([pair("google/nb3")], label)).toBe("Nano Banana 3");
  expect(selectionLabel([pair("runware/gpt", "high")], label)).toBe(
    "GPT Image 2.6 · High",
  );
});

test("several pairs, each model once, read as N models", () => {
  expect(
    selectionLabel(
      [pair("google/nb3"), pair("runware/gpt", "low"), pair("runware/flux")],
      label,
    ),
  ).toBe("3 models");
  // The same label from two accounts is two models.
  expect(selectionLabel([pair("google/nb3"), pair("runware/nb3")], label)).toBe(
    "2 models",
  );
});

test("a model picked more than once reads as N variants, N counting pairs", () => {
  expect(
    selectionLabel(
      [
        pair("google/nb3"),
        pair("runware/gpt", "low"),
        pair("runware/gpt", "high"),
        pair("runware/flux"),
      ],
      label,
    ),
  ).toBe("4 variants");
  expect(
    selectionLabel(
      [pair("runware/gpt", "low"), pair("runware/gpt", "high")],
      label,
    ),
  ).toBe("2 variants");
});
