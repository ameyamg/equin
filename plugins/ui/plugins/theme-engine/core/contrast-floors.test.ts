import { describe, expect, it } from "bun:test";

import { contrastRatio, parseColor, type Rgba } from "./color";
import { defineTokenGroup } from "./define-token-group";
import { resolveTheme } from "./resolve-theme";
import type { Theme } from "./theme";

const palette = defineTokenGroup("floor-test-palette", {
  background: { default: "oklch(1 0 0)", darkDefault: "oklch(0.145 0 0)" },
  card: { default: "oklch(1 0 0)", darkDefault: "oklch(0.205 0 0)" },
  primary: {
    default: "oklch(0.44 0.09 240)",
    darkDefault: "oklch(0.44 0.09 240)",
  },
  primaryText: {
    default: "var(--primary)",
    contrastFloor: { role: "text", against: ["--background", "--card"] },
  },
});

const MARK = { role: "mark", against: ["--card"] } as const;
const ramp = defineTokenGroup("floor-test-ramp", {
  one: {
    default: "oklch(0.60 0.13 252)",
    darkDefault: "oklch(0.81 0.10 252)",
    contrastFloor: MARK,
  },
  two: {
    default: "oklch(0.42 0.18 266)",
    darkDefault: "oklch(0.60 0.19 264)",
    contrastFloor: MARK,
  },
});

const groups = [palette, ramp];

function resolve(...fragments: Theme["fragments"]) {
  const themes = new Map<string, Theme>([
    ["t", { id: "t", label: "T", source: "built-in", fragments }],
  ]);
  return resolveTheme("t", themes, groups);
}

/** A resolved token's contrast on the resolved card, in one scheme. */
function onCard(
  r: ReturnType<typeof resolve>,
  scheme: "light" | "dark",
  groupId: string,
  token: string,
): number {
  const vars = new Map<string, string>();
  for (const g of groups) {
    for (const [k, name] of Object.entries(g.vars)) {
      vars.set(name, r.theme.groups[g.id]![scheme][k]!);
    }
  }
  const read = (v: string): Rgba => parseColor(v, (n) => vars.get(n))!;
  return contrastRatio(
    read(r.theme.groups[groupId]![scheme][token]!),
    read("var(--card)"),
  );
}

describe("contrast floors", () => {
  it("lifts a fill used as text where it does not read, and only there", () => {
    const r = resolve();
    // Light: the deep fill reads on white, so it is followed as is.
    expect(r.theme.groups[palette.id]!.light.primaryText).toBe(
      "var(--primary)",
    );
    // Dark: L 0.44 reads 2.3:1 on the card — lifted, hue kept, to the floor.
    const dark = r.theme.groups[palette.id]!.dark.primaryText!;
    expect(dark).toMatch(/^oklch\(0\.\d+ 0\.09 240\)$/);
    expect(onCard(r, "dark", palette.id, "primaryText")).toBeGreaterThan(4.5);
    expect(r.belowFloor).toEqual([]);
  });

  it("follows a theme's own fill, lifting it in whichever scheme it misses", () => {
    // A dark-only theme (both schemes dark) with a grey button fill.
    const r = resolve(
      palette.fragment({
        light: { background: "#080809", card: "#111113", primary: "#323133" },
        dark: { background: "#080809", card: "#111113", primary: "#323133" },
      }),
    );
    for (const scheme of ["light", "dark"] as const) {
      expect(onCard(r, scheme, palette.id, "primaryText")).toBeGreaterThan(4.5);
    }
  });

  it("keeps a value the theme set itself, and reports it under the floor", () => {
    const r = resolve(
      palette.fragment({ light: { primaryText: "#9ab" }, dark: {} }),
    );
    expect(r.theme.groups[palette.id]!.light.primaryText).toBe("#9ab");
    expect(r.belowFloor).toEqual([
      expect.objectContaining({
        reason: "set-below-floor",
        groupId: palette.id,
        token: "primaryText",
        scheme: "light",
        worstOn: "--background",
      }),
    ]);
  });

  it("gives a dark-only theme's light half the whole dark set, so a ramp stays a ramp", () => {
    const r = resolve(
      palette.fragment({
        light: { background: "#080809", card: "#111113" },
        dark: {},
      }),
    );
    expect(r.theme.groups[ramp.id]!.light).toEqual({
      one: "oklch(0.81 0.10 252)",
      two: "oklch(0.60 0.19 264)",
    });
  });

  it("lifts what neither set reads with, one token at a time", () => {
    // A mid-grey card: the light set's `two` and the dark set's `two` both miss.
    const r = resolve(
      palette.fragment({ light: { card: "oklch(0.45 0 0)" }, dark: {} }),
    );
    expect(onCard(r, "light", ramp.id, "two")).toBeGreaterThanOrEqual(3);
    expect(r.belowFloor.filter((m) => m.groupId === ramp.id)).toEqual([]);
  });

  it("reports a value it cannot measure rather than guess", () => {
    const r = resolve(
      palette.fragment({ light: {}, dark: { primary: "currentColor" } }),
    );
    expect(r.belowFloor).toEqual([
      expect.objectContaining({ reason: "unmeasurable", scheme: "dark" }),
    ]);
    expect(r.theme.groups[palette.id]!.dark.primaryText).toBe("var(--primary)");
  });

  it("refuses a floored token used as another's surface", () => {
    const bad = defineTokenGroup("floor-test-bad", {
      inkA: {
        default: "#000000",
        darkDefault: "#ffffff",
        contrastFloor: { role: "text", against: ["--ink-b"] },
      },
      inkB: {
        default: "#ffffff",
        darkDefault: "#000000",
        contrastFloor: { role: "text", against: ["--card"] },
      },
    });
    expect(() =>
      resolveTheme(
        "t",
        new Map([
          ["t", { id: "t", label: "T", source: "built-in", fragments: [] }],
        ]),
        [palette, bad],
      ),
    ).toThrow(/itself floored/);
  });
});

describe("a floor over a translucent layer", () => {
  // White ground, a 14% accent tint laid on it, and an accent text that reads
  // at 4.5:1 on the bare white but not on the tint.
  const tinted = defineTokenGroup("floor-test-tinted", {
    background: { default: "oklch(1 0 0)", darkDefault: "oklch(1 0 0)" },
    tint: {
      default: "color-mix(in oklab, oklch(0.55 0.2 260) 14%, transparent)",
      darkDefault: "color-mix(in oklab, oklch(0.55 0.2 260) 14%, transparent)",
    },
    bare: {
      default: "oklch(0.54 0.2 260)",
      contrastFloor: { role: "text", against: ["--background"] },
    },
    onTint: {
      default: "oklch(0.54 0.2 260)",
      contrastFloor: {
        role: "text",
        against: ["--background"],
        over: "--tint",
      },
    },
  });

  function resolveTinted() {
    const themes = new Map<string, Theme>([
      ["t", { id: "t", label: "T", source: "built-in", fragments: [] }],
    ]);
    return resolveTheme("t", themes, [tinted]);
  }

  it("reads the colour on the layer composited over the surface, and lifts it there", () => {
    const values = resolveTinted().theme.groups[tinted.id]!.light;
    const lookup = (n: string) =>
      ({ "--background": values.background, "--tint": values.tint })[n];
    const white = parseColor("var(--background)", lookup)!;
    const layer = parseColor("var(--tint)", lookup)!;
    const ground: Rgba = {
      r: layer.r * layer.a + white.r * (1 - layer.a),
      g: layer.g * layer.a + white.g * (1 - layer.a),
      b: layer.b * layer.a + white.b * (1 - layer.a),
      a: 1,
    };
    // The bare floor is met on white, and kept as written, though it misses
    // on the tint.
    expect(
      contrastRatio(parseColor(values.bare!)!, white),
    ).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(parseColor(values.bare!)!, ground)).toBeLessThan(4.5);
    // The floor over the tint lifts it until it reads there.
    expect(values.onTint).not.toBe("oklch(0.54 0.2 260)");
    expect(
      contrastRatio(parseColor(values.onTint!)!, ground),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it("refuses a floored token as the layer", () => {
    const bad = defineTokenGroup("floor-test-bad-layer", {
      background: { default: "oklch(1 0 0)", darkDefault: "oklch(1 0 0)" },
      a: {
        default: "oklch(0.5 0.1 260)",
        contrastFloor: { role: "text", against: ["--background"] },
      },
      b: {
        default: "oklch(0.5 0.1 260)",
        contrastFloor: { role: "text", against: ["--background"], over: "--a" },
      },
    });
    const themes = new Map<string, Theme>([
      ["t", { id: "t", label: "T", source: "built-in", fragments: [] }],
    ]);
    expect(() => resolveTheme("t", themes, [bad])).toThrow(/itself floored/);
  });
});
