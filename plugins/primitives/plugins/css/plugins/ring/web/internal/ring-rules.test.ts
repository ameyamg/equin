import { describe, expect, test } from "bun:test";
import { ringClassFault, ringHostFault, type HostStyle } from "./ring-rules";

function host(position: string, extra: Partial<HostStyle> = {}): HostStyle {
  return {
    position,
    transform: "none",
    filter: "none",
    perspective: "none",
    contain: "none",
    ...extra,
  };
}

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
  test("a static parent is refused, any position passes", () => {
    expect(ringHostFault("absolute", host("static"))).toBeDefined();
    for (const p of ["relative", "absolute", "fixed", "sticky", ""])
      expect(ringHostFault("absolute", host(p))).toBeUndefined();
  });
  test("a static parent that is a containing block passes", () => {
    for (const extra of [
      { transform: "matrix(1, 0, 0, 1, 0, 0)" },
      { filter: "blur(1px)" },
      { perspective: "10px" },
      { contain: "layout" },
      { contain: "paint" },
    ])
      expect(ringHostFault("absolute", host("static", extra))).toBeUndefined();
  });
  test("not judged where the ring's own styles do not apply (no stylesheet)", () => {
    expect(ringHostFault("static", host("static"))).toBeUndefined();
  });
});
