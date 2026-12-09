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
  square: { width: 1024, height: 1024 },
  landscape: { width: 1536, height: 1024 },
  portrait: { width: 1024, height: 1536 },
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
    usdPerImage: { square: 0.04, landscape: 0.05, portrait: 0.05 },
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
      low: { square: 0.01, landscape: 0.02, portrait: 0.02 },
      high: { square: 0.17, landscape: 0.25, portrait: 0.25 },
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
      size: "square",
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
    size: "square",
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
  test("flat: per image by size × count", () => {
    expect(
      usd(
        estimateCostUsd(flat, {
          size: "landscape",
          quality: null,
          count: 4,
          transparent: false,
        }),
      ),
    ).toBeCloseTo(0.2);
  });
  test("by quality", () => {
    expect(
      usd(
        estimateCostUsd(tiered, {
          size: "square",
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
        size: "square",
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
        size: "portrait",
        quality: "high",
        count: 9,
        transparent: true,
      }),
    ).toEqual({
      size: "portrait",
      quality: null,
      count: 4,
      transparent: false,
    });
  });
  test("a quality kept when offered, else the default", () => {
    expect(
      fitSettings(tiered, {
        size: "square",
        quality: "high",
        count: 1,
        transparent: true,
      }).quality,
    ).toBe("high");
    expect(
      fitSettings(tiered, {
        size: "square",
        quality: "medium",
        count: 1,
        transparent: false,
      }).quality,
    ).toBe("low");
    expect(
      fitSettings(tiered, {
        size: "square",
        quality: null,
        count: 1,
        transparent: false,
      }).quality,
    ).toBe("low");
  });
  test("always fits", () => {
    for (const m of [flat, tiered]) {
      const s = fitSettings(m, {
        size: "square",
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
          low: { square: 1, landscape: 1, portrait: 1 },
          medium: { square: 2, landscape: 2, portrait: 2 },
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
  test("a by-quality price must name a quality", () => {
    expect(
      ImageModelSpecSchema.safeParse({
        ...flat,
        pricing: { kind: "by-quality", usdPerImage: {} },
      }).success,
    ).toBe(false);
  });
});
