import { describe, expect, test } from "bun:test";
import {
  ImageProviderIdSchema,
  imageModelId,
  type ImageModel,
} from "@plugins/media/plugins/image-gen/plugins/providers/core";
import {
  describeRequestError,
  preferredModelMisses,
  resolvePreferredModel,
} from "./words";
import { spendMonthOf, spendMonthRange } from "./live";

function model(provider: string, key: string): ImageModel {
  const p = ImageProviderIdSchema.parse(provider);
  return {
    id: imageModelId(p, key),
    provider: p,
    key,
    label: key,
    family: "F",
    mark: { emoji: "🧪", short: "1" },
    description: "",
    sizes: {
      square: { width: 8, height: 8 },
      landscape: { width: 16, height: 8 },
      portrait: { width: 8, height: 16 },
    },
    pricing: {
      kind: "flat",
      usdPerImage: { square: 0.01, landscape: 0.01, portrait: 0.01 },
    },
    maxCount: 4,
    maxReferences: 1,
    transparency: false,
  };
}

const google = model("google", "gemini-nano-banana-3");
const runware = model("runware", "google:gemini-nano-banana@3");
const fake = model("fake", "test-pattern");
const preferred = [google.id as string, runware.id as string];

describe("resolvePreferredModel", () => {
  test("the first preferred id the catalog lists wins", () => {
    const both = resolvePreferredModel(preferred, [runware, google, fake]);
    expect(both.ok && both.model.id).toBe(google.id);
    const runwareOnly = resolvePreferredModel(preferred, [fake, runware]);
    expect(runwareOnly.ok && runwareOnly.model.id).toBe(runware.id);
  });
  test("none listed is an answer naming the catalog, never another model", () => {
    const none = resolvePreferredModel(preferred, [fake]);
    expect(none.ok).toBe(false);
    expect(!none.ok && none.message).toContain("fake/test-pattern");
    expect(!none.ok && none.message).toContain("Settings → Config");
  });
});

test("preferredModelMisses names the ids the catalog lacks", () => {
  expect(preferredModelMisses(preferred, [runware])).toEqual([
    google.id as string,
  ]);
  expect(preferredModelMisses(preferred, [google, runware])).toEqual([]);
});

test("describeRequestError words every kind", () => {
  expect(describeRequestError({ kind: "not-connected" }, "Runware")).toContain(
    "Settings → Accounts",
  );
  expect(
    describeRequestError(
      { kind: "provider-failed", message: "boom", retryable: true },
      "X",
    ),
  ).toContain("asking again may work");
  expect(describeRequestError({ kind: "interrupted" }, "X")).toContain(
    "interrupted",
  );
});

test("spend months are UTC calendar months", () => {
  expect(spendMonthOf(new Date("2026-12-31T23:59:59Z"))).toBe("2026-12");
  const { start, end } = spendMonthRange("2026-12");
  expect(start.toISOString()).toBe("2026-12-01T00:00:00.000Z");
  expect(end.toISOString()).toBe("2027-01-01T00:00:00.000Z");
  expect(() => spendMonthRange("2026-13")).toThrow();
});
