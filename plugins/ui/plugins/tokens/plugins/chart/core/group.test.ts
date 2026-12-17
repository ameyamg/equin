import { describe, expect, it } from "bun:test";

import {
  resolveTheme,
  type Theme,
} from "@plugins/ui/plugins/theme-engine/core";
import {
  deltaEOk,
  parseColor,
  type Rgba,
} from "@plugins/ui/plugins/theme-engine/core/testing";
import { colorPaletteGroup } from "@plugins/ui/plugins/tokens/plugins/color-palette/core";
import { chartGroup } from "./group";

// The default theme (every group at its schema defaults), resolved as a scope
// paints it.
const groups = [colorPaletteGroup, chartGroup];
const defaultTheme: Theme = {
  id: "default",
  label: "Default",
  source: "built-in",
  fragments: [],
};
const resolution = resolveTheme(
  "default",
  new Map([["default", defaultTheme]]),
  groups,
);

describe("the default chart palette", () => {
  it("reads as marks on the card and the page in both schemes, with nothing lifted", () => {
    expect(resolution.belowFloor).toEqual([]);
    for (const scheme of ["light", "dark"] as const) {
      expect(resolution.theme.groups[chartGroup.id]![scheme]).toEqual(
        Object.fromEntries(
          Object.entries(
            chartGroup.schema as Record<
              string,
              { default: string; darkDefault?: string }
            >,
          ).map(([k, f]) => [
            k,
            scheme === "light" ? f.default : (f.darkDefault ?? f.default),
          ]),
        ),
      );
    }
  });

  it("keeps every two colours apart in each scheme", () => {
    for (const scheme of ["light", "dark"] as const) {
      const colors: Rgba[] = Object.values(
        resolution.theme.groups[chartGroup.id]![scheme],
      ).map((v) => parseColor(v)!);
      for (let i = 0; i < colors.length; i++) {
        for (let j = i + 1; j < colors.length; j++) {
          expect(deltaEOk(colors[i]!, colors[j]!)).toBeGreaterThan(0.05);
        }
      }
    }
  });
});
