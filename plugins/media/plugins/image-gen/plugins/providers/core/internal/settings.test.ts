import { describe, expect, test } from "bun:test";
import {
  ImageModelSpecSchema,
  modelQualities,
  parseImageModelId,
  InvalidImageModelIdError,
  type ImageModelSpec,
} from "./model";
import {
  ImageRequestMisfitError,
  assertRequestFits,
  defaultSettings,
  estimateCostUsd,
  fitSettings,
  requestMisfits,
} from "./settings";

const sizes = {
  "1:1": { width: 1024, height: 1024 },
  "3:2": { width: 1536, height: 1024 },
  "2:3": { width: 1024, height: 1536 },
};

const flat: ImageModelSpec = {
  key: "acme:flat@1",
  label: "Flat",
  family: "Acme",
  mark: { emoji: "🧪", short: "1" },
  description: "",
  sizes,
  pricing: {
    kind: "flat",
    usdPerImage: 0.04,
  },
  maxCount: 4,
  maxReferences: 0,
  transparency: false,
};

const tiered: ImageModelSpec = {
  ...flat,
  key: "acme:tiered@1",
  label: "Tiered",
  pricing: {
    kind: "by-quality",
    usdPerImage: {
      low: 0.01,
      high: 0.17,
    },
  },
  maxReferences: 4,
  transparency: true,
};

describe("modelQualities", () => {
  test("a flat model has no quality knob", () => {
    expect(modelQualities(flat)).toEqual([]);
  });
  test("a by-quality model offers exactly what it prices, low to high", () => {
    expect(modelQualities(tiered)).toEqual(["low", "high"]);
  });
});

describe("defaultSettings", () => {
  test("flat → quality null", () => {
    expect(defaultSettings(flat)).toEqual({
      size: "1:1",
      quality: null,
      count: 1,
      transparent: false,
    });
  });
  test("no medium → the lowest offered", () => {
    expect(defaultSettings(tiered).quality).toBe("low");
  });
  test("the default always fits", () => {
    for (const m of [flat, tiered]) {
      expect(
        requestMisfits(m, { settings: defaultSettings(m), referenceCount: 0 }),
      ).toEqual([]);
    }
  });
});

describe("requestMisfits", () => {
  const base = {
    size: "1:1",
    quality: null,
    count: 1,
    transparent: false,
  } as const;
  test("a quality on a flat model", () => {
    expect(
      requestMisfits(flat, {
        settings: { ...base, quality: "high" },
        referenceCount: 0,
      }),
    ).toHaveLength(1);
  });
  test("no quality on a tiered model", () => {
    expect(
      requestMisfits(tiered, { settings: base, referenceCount: 0 }),
    ).toHaveLength(1);
  });
  test("a quality not offered", () => {
    expect(
      requestMisfits(tiered, {
        settings: { ...base, quality: "medium" },
        referenceCount: 0,
      })[0],
    ).toContain("not offered");
  });
  test("count, transparency and references, all reported", () => {
    const reasons = requestMisfits(flat, {
      settings: { ...base, count: 5, transparent: true },
      referenceCount: 1,
    });
    expect(reasons).toEqual([
      "at most 4 images per request (got 5)",
      "it cannot make a transparent background",
      "it takes no reference images",
    ]);
  });
  test("a fractional or zero count", () => {
    expect(
      requestMisfits(flat, {
        settings: { ...base, count: 0 },
        referenceCount: 0,
      }),
    ).toHaveLength(1);
    expect(
      requestMisfits(flat, {
        settings: { ...base, count: 1.5 },
        referenceCount: 0,
      }),
    ).toHaveLength(1);
  });
  test("assertRequestFits throws the named error", () => {
    expect(() =>
      assertRequestFits(flat, {
        settings: { ...base, count: 9 },
        referenceCount: 0,
      }),
    ).toThrow(ImageRequestMisfitError);
  });
});

const usd = (e: ReturnType<typeof estimateCostUsd>) => (e.ok ? e.usd : NaN);

describe("estimateCostUsd", () => {
  test("flat: per image × count, whatever the aspect ratio", () => {
    expect(
      usd(
        estimateCostUsd(flat, {
          size: "3:2",
          quality: null,
          count: 4,
          transparent: false,
        }),
      ),
    ).toBeCloseTo(0.16);
  });
  test("by quality", () => {
    expect(
      usd(
        estimateCostUsd(tiered, {
          size: "1:1",
          quality: "high",
          count: 2,
          transparent: false,
        }),
      ),
    ).toBeCloseTo(0.34);
  });
  test("an impossible request has no estimate, its reasons instead", () => {
    expect(
      estimateCostUsd(tiered, {
        size: "1:1",
        quality: null,
        count: 1,
        transparent: false,
      }),
    ).toEqual({ ok: false, reasons: ["a quality is required: low, high"] });
  });
});

describe("fitSettings", () => {
  test("a model switch: quality dropped, count clamped, transparency off", () => {
    expect(
      fitSettings(flat, {
        size: "2:3",
        quality: "high",
        count: 9,
        transparent: true,
      }),
    ).toEqual({
      size: "2:3",
      quality: null,
      count: 4,
      transparent: false,
    });
  });
  test("a quality kept when offered, else the default", () => {
    expect(
      fitSettings(tiered, {
        size: "1:1",
        quality: "high",
        count: 1,
        transparent: true,
      }).quality,
    ).toBe("high");
    expect(
      fitSettings(tiered, {
        size: "1:1",
        quality: "medium",
        count: 1,
        transparent: false,
      }).quality,
    ).toBe("low");
    expect(
      fitSettings(tiered, {
        size: "1:1",
        quality: null,
        count: 1,
        transparent: false,
      }).quality,
    ).toBe("low");
  });
  test("an aspect ratio the model lacks becomes the closest it offers", () => {
    const fit = (size: "16:9" | "9:16") =>
      fitSettings(flat, { size, quality: null, count: 1, transparent: false })
        .size;
    expect(fit("16:9")).toBe("3:2");
    expect(fit("9:16")).toBe("2:3");
  });
  test("always fits", () => {
    for (const m of [flat, tiered]) {
      const s = fitSettings(m, {
        size: "1:1",
        quality: "medium",
        count: 0,
        transparent: true,
      });
      expect(requestMisfits(m, { settings: s, referenceCount: 0 })).toEqual([]);
    }
  });
});

describe("defaultSettings picks medium when offered", () => {
  test("medium", () => {
    const withMedium: ImageModelSpec = {
      ...tiered,
      pricing: {
        kind: "by-quality",
        usdPerImage: {
          low: 1,
          medium: 2,
        },
      },
    };
    expect(defaultSettings(withMedium).quality).toBe("medium");
  });
});

describe("ids and specs", () => {
  test("parseImageModelId", () => {
    expect(
      parseImageModelId("runware/google:gemini-nano-banana@3") as string,
    ).toBe("runware/google:gemini-nano-banana@3");
    expect(() => parseImageModelId("google:gemini")).toThrow(
      InvalidImageModelIdError,
    );
    expect(() => parseImageModelId("Runware/x")).toThrow(
      InvalidImageModelIdError,
    );
    expect(() => parseImageModelId("runware/a b")).toThrow(
      InvalidImageModelIdError,
    );
  });
  test("a model offers 1:1", () => {
    expect(
      ImageModelSpecSchema.safeParse({
        ...flat,
        sizes: { "3:2": { width: 3, height: 2 } },
      }).success,
    ).toBe(false);
  });
  test("an aspect ratio the model lacks is a misfit, naming what it offers", () => {
    expect(
      requestMisfits(flat, {
        settings: { size: "16:9", quality: null, count: 1, transparent: false },
        referenceCount: 0,
      }),
    ).toEqual(["aspect ratio 16:9 is not offered (1:1, 2:3, 3:2)"]);
  });
  test("a by-quality price must name a quality", () => {
    expect(
      ImageModelSpecSchema.safeParse({
        ...flat,
        pricing: { kind: "by-quality", usdPerImage: {} },
      }).success,
    ).toBe(false);
  });
});
