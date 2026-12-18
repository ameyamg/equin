import { describe, expect, test } from "bun:test";
import { ringClassFault, ringHostFault } from "./ring-rules";

describe("ringClassFault", () => {
  test("ring colours, their variants and a transition pass", () => {
    for (const ok of [
      "ring-primary/40",
      "ring-border",
      "ring-transparent",
      "transition-shadow duration-150 ring-primary",
      "ring-cover-ring transition-shadow group-hover/cover:ring-cover-ring-hover group-data-[cover-held=true]/cover:ring-cover-ring-hover",
      "group-aria-[current=true]/caret-host:ring-ring/50",
      "ring-[color:var(--x)]",
      "ring-(color:--x)",
      "",
    ])
      expect(ringClassFault(ok)).toBeUndefined();
  });

  test("a width, the inset switch, an offset or any other class is named", () => {
    expect(ringClassFault("ring-2 ring-primary")).toBe("ring-2");
    expect(ringClassFault("ring-primary hover:ring-[3px]")).toBe(
      "hover:ring-[3px]",
    );
    expect(ringClassFault("ring-inset ring-primary")).toBe("ring-inset");
    expect(ringClassFault("ring-offset-2")).toBe("ring-offset-2");
    expect(ringClassFault("ring")).toBe("ring");
    expect(ringClassFault("ring-primary rounded-md")).toBe("rounded-md");
    expect(ringClassFault("absolute ring-primary")).toBe("absolute");
    for (const width of [
      "ring-[length:3px]",
      "ring-(length:--w)",
      "ring-[calc(1px+1px)]",
      "ring-[var(--w)]",
      "ring-(--w)",
    ])
      expect(ringClassFault(width)).toBe(width);
  });
});

describe("ringHostFault", () => {
  test("a box made static, under any variant, is refused", () => {
    expect(ringHostFault("rounded-md static")).toBeDefined();
    expect(ringHostFault("relative md:static")).toBeDefined();
  });
  test("any other position passes", () => {
    for (const ok of [
      "relative rounded-md",
      "absolute",
      "sticky top-0",
      "fixed",
      "",
    ])
      expect(ringHostFault(ok)).toBeUndefined();
  });
});
