import { describe, it, expect } from "bun:test";

import { both, defineTokenGroup } from "./define-token-group";
import { defineFixedTheme, extendFixedTheme } from "./fixed-theme";

const type = defineTokenGroup("type", { body: { default: "14px" } });
const palette = defineTokenGroup("palette", {
  primary: { default: "blue" },
  ground: { default: "white", darkDefault: "white" },
});
const shape = defineTokenGroup("shape", { radius: { default: "4px" } });

const base = defineFixedTheme({
  id: "base",
  label: "Base",
  scheme: "dark",
  fragments: [
    type.fragment(both({ body: "12px" })),
    palette.fragment(both({ primary: "grey", ground: "black" })),
  ],
});

describe("extendFixedTheme", () => {
  it("lays the fragments over the base's, token by token, and keeps the rest", () => {
    const ext = extendFixedTheme(base, {
      id: "ext",
      label: "Ext",
      fragments: [
        palette.fragment(both({ primary: "periwinkle" })),
        shape.fragment(both({ radius: "8px" })),
      ],
    });
    expect(ext.kind).toBe("fixed-theme");
    expect(ext.scheme).toBe("dark");
    expect(ext.fragments).toEqual([
      { groupId: "type", light: { body: "12px" }, dark: { body: "12px" } },
      {
        groupId: "palette",
        light: { primary: "periwinkle", ground: "black" },
        dark: { primary: "periwinkle", ground: "black" },
      },
      { groupId: "shape", light: { radius: "8px" }, dark: { radius: "8px" } },
    ]);
    // The base is untouched.
    expect(base.fragments[1]?.light).toEqual({
      primary: "grey",
      ground: "black",
    });
  });

  it("refuses two fragments for one group", () => {
    expect(() =>
      extendFixedTheme(base, {
        id: "ext",
        label: "Ext",
        fragments: [
          palette.fragment(both({ primary: "a" })),
          palette.fragment(both({ ground: "b" })),
        ],
      }),
    ).toThrow(/two fragments for token group "palette"/);
  });
});
