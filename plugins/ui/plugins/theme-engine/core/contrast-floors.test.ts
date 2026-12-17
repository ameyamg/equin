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
