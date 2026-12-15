import { it, expect } from "bun:test";

import { mergeGroupValues, type GroupLayer } from "./merge-group-values";
import type { TokenGroupSchema } from "./define-token-group";

const schema: TokenGroupSchema = {
  fontSizeCaption: { default: "0.75rem" },
  fontSizeBody: { default: "1rem" },
  fontSizeTitle: { default: "2rem" },
};

it("fills holes from schema defaults while preset values win where present", () => {
  const result = mergeGroupValues(
    schema,
    // sparse preset: only some keys, and different sets per mode
    [{ light: { fontSizeBody: "0.9rem" }, dark: { fontSizeTitle: "2.5rem" } }],
  );

  // all schema keys are present in both modes
  expect(Object.keys(result.light).sort()).toEqual(Object.keys(schema).sort());
  expect(Object.keys(result.dark).sort()).toEqual(Object.keys(schema).sort());

  // preset values win where present
  expect(result.light.fontSizeBody).toBe("0.9rem");
  expect(result.dark.fontSizeTitle).toBe("2.5rem");

  // holes fall through to schema defaults
  expect(result.light.fontSizeCaption).toBe("0.75rem");
  expect(result.light.fontSizeTitle).toBe("2rem");
  expect(result.dark.fontSizeCaption).toBe("0.75rem");
  expect(result.dark.fontSizeBody).toBe("1rem");
});

it("non-empty overrides win over preset and default; empty-string overrides are ignored", () => {
  const result = mergeGroupValues(schema, [
    { light: { fontSizeBody: "0.9rem" }, dark: {} },
    {
      light: { fontSizeBody: "1.1rem", fontSizeCaption: "" },
      dark: { fontSizeTitle: "3rem" },
    },
  ]);

  // override wins over preset value
  expect(result.light.fontSizeBody).toBe("1.1rem");
  // override wins over schema default
  expect(result.dark.fontSizeTitle).toBe("3rem");
  // empty-string override is ignored → falls back to schema default
  expect(result.light.fontSizeCaption).toBe("0.75rem");
});

it("fills dark-mode holes from a field's darkDefault, light-mode holes from its default", () => {
  const result = mergeGroupValues(
    {
      background: { default: "white", darkDefault: "black" },
      radius: { default: "0.5rem" },
    },
    [],
  );
  expect(result.light).toEqual({ background: "white", radius: "0.5rem" });
  // A field with no darkDefault is mode-independent: dark reuses `default`.
  expect(result.dark).toEqual({ background: "black", radius: "0.5rem" });
});

it("a complete preset is unchanged (defaults are no-ops)", () => {
  const complete = {
    light: {
      fontSizeCaption: "0.7rem",
      fontSizeBody: "0.95rem",
      fontSizeTitle: "1.9rem",
    },
    dark: {
      fontSizeCaption: "0.71rem",
      fontSizeBody: "0.96rem",
      fontSizeTitle: "1.91rem",
    },
  };
  const result = mergeGroupValues(schema, [complete]);
  expect(result.light).toEqual(complete.light);
  expect(result.dark).toEqual(complete.dark);
});

const tuned: TokenGroupSchema = {
  primary: { default: "blue", darkDefault: "deep-blue" },
  primaryText: {
    default: "var(--primary)",
    darkDefault: "var(--primary)",
    tunedDarkDefault: { value: "light-blue", forDefaultOf: "primary" },
  },
};

it("paints a tuned dark default only while the token it is tuned for is at its default", () => {
  const at = (...layers: GroupLayer[]) =>
    mergeGroupValues(tuned, layers).dark.primaryText;

  const base = mergeGroupValues(tuned, []);
  expect(base.dark.primaryText).toBe("light-blue");
  expect(base.light.primaryText).toBe("var(--primary)");

  // A theme that recolours primary: its text form follows it again.
  expect(at({ dark: { primary: "red" } })).toBe("var(--primary)");
  // A light-only primary leaves the dark half's tuned default alone.
  expect(at({ light: { primary: "red" } })).toBe("light-blue");
  // Primary put back to its default by a later layer: the tint is back.
  expect(
    at({ dark: { primary: "red" } }, { dark: { primary: "deep-blue" } }),
  ).toBe("light-blue");
});

it("a layer that sets the tuned token itself wins, whatever later layers do", () => {
  const at = (...layers: GroupLayer[]) =>
    mergeGroupValues(tuned, layers).dark.primaryText;

  // Set to the tuned value under a recoloured primary, then extended.
  expect(
    at(
      { dark: { primary: "red", primaryText: "light-blue" } },
      { dark: { background: "x" } },
    ),
  ).toBe("light-blue");
  // Set to its fallback under the default primary, then extended.
  expect(
    at(
      { dark: { primaryText: "var(--primary)" } },
      { dark: { primary: "deep-blue" } },
    ),
  ).toBe("var(--primary)");
  // The order of the layers that leave it alone never matters.
  expect(at({ dark: { primary: "red" } }, {})).toBe(
    at({}, { dark: { primary: "red" } }),
  );
});
