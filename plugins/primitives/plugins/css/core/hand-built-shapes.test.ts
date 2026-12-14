import { describe, expect, it } from "bun:test";
import { findHandBuiltShapes } from "./hand-built-shapes";

const shapes = (path: string, text: string): string[] =>
  findHandBuiltShapes(path, text).map((h) => `${h.shape}@${h.line}`);

describe("findHandBuiltShapes", () => {
  it("reads a grid, a sideways scroller and a hover reveal from a stylesheet", () => {
    const css = [
      "/* display: grid in a comment is no grid */",
      ".a { display: grid; }",
      ".b { overflow-x: auto; }",
      ".hide { opacity: 0; }",
      ".card:hover .hide { opacity: 1; }",
    ].join("\n");
    expect(shapes("x.css", css)).toEqual([
      "grid@2",
      "sideways-scroll@3",
      "hover-reveal@5",
    ]);
  });

  it("reads each spelling of a grid and of a sideways scroller", () => {
    expect(shapes("x.css", ".a { grid-template-columns: 1fr 1fr; }")).toEqual([
      "grid@1",
    ]);
    expect(shapes("x.css", ".a { display: inline-grid; }")).toEqual(["grid@1"]);
    expect(shapes("x.css", ".a { overflow: auto hidden; }")).toEqual([
      "sideways-scroll@1",
    ]);
    expect(shapes("x.css", ".a { scroll-snap-type: x mandatory; }")).toEqual([
      "sideways-scroll@1",
    ]);
  });

  it("does not read what is no such shape", () => {
    const css = [
      ".a { overflow: auto; }", // both axes: not a sideways scroller
      ".a { overflow-x: hidden; }",
      ".b:hover { opacity: 0.8; }", // the hovered box itself: no reveal
      "@media (hover: none) { .c { opacity: 1; } }",
      ".d { display: flex; }",
      '.e::after { content: "display: grid"; }',
      ".f { display: grid; place-items: center; }", // centring: Center's, not a grid
    ].join("\n");
    expect(shapes("x.css", css)).toEqual([]);
  });

  it("reads a reveal under a hovered ancestor in nested rules", () => {
    expect(
      shapes(
        "x.css",
        ".x { opacity: 0 }\n.card {\n  &:hover > .x {\n    opacity: 1;\n  }\n}",
      ),
    ).toEqual(["hover-reveal@4"]);
    expect(
      shapes("x.css", ".tag { opacity: 0 }\n:hover > .tag { opacity: 0.6; }"),
    ).toEqual(["hover-reveal@2"]);
  });

  it("reads a reveal by display or visibility, not a hover that hides", () => {
    expect(
      shapes(
        "x.css",
        ".x { display: none }\n.row:hover > .x { display: inline-flex; }",
      ),
    ).toEqual(["hover-reveal@2"]);
    expect(
      shapes(
        "x.css",
        ".x { visibility: hidden !important }\n.row:focus-within .x:focus-visible { visibility: visible; }",
      ),
    ).toEqual(["hover-reveal@2"]);
    expect(
      shapes(
        "x.css",
        ".x { opacity: 0 }\n.row:hover:not(.busy) .x { opacity: 1; }",
      ),
    ).toEqual(["hover-reveal@2"]);
    const none = [
      ".tag, .b, .c { opacity: 0; display: none; visibility: hidden }",
      ":hover > .tag { opacity: 0; }", // a hover that hides
      ".a:hover + .b { display: none; }",
      ".a:hover .c { visibility: hidden; }",
      ".tab:hover + .tab::before { opacity: 1; }", // a pseudo-element
      ".card:hover .thumb { opacity: 0.8; }", // a dim: never hidden at rest
      ".fill { opacity: 0; pointer-events: none }",
      ".seek:hover .fill { opacity: 1; }", // decoration: stays inert
    ].join("\n");
    expect(shapes("x.css", none)).toEqual([]);
    expect(
      shapes(
        "x.css",
        ".btn { opacity: 0; pointer-events: none }\n.row:hover .btn { opacity: 1; pointer-events: auto }",
      ),
    ).toEqual(["hover-reveal@2"]);
  });

  it("reads the grid shorthand as tracks, not a cell's placement", () => {
    expect(shapes("x.css", ".a { grid: auto / 1fr 1fr; }")).toEqual(["grid@1"]);
    expect(shapes("x.css", ".a { grid-column: span 2; }")).toEqual([]);
  });

  it("reads class strings and style keys in a component", () => {
    const tsx = [
      '<div className="grid-cols-2 gap-sm" />',
      '<div className="overflow-x-auto" />',
      '<span className="opacity-0 group-hover:opacity-100" />',
      "<div style={{ gridTemplateColumns: '1fr' }} />",
    ].join("\n");
    expect(shapes("x.tsx", tsx)).toEqual([
      "grid@1",
      "sideways-scroll@2",
      "hover-reveal@3",
    ]);
  });

  it("splits a selector list only at its top-level commas", () => {
    expect(
      shapes(
        "x.css",
        ".x { opacity: 0 }\n:is(.a, .b):hover .x { opacity: 1; }",
      ),
    ).toEqual(["hover-reveal@2"]);
  });

  it("reads a centring grid that also lays out tracks as a grid", () => {
    expect(
      shapes(
        "x.css",
        ".a { display: grid; place-items: center; grid-template-columns: 1fr 1fr; }",
      ),
    ).toEqual(["grid@1"]);
  });

  it("skips comments in a component", () => {
    expect(
      shapes(
        "x.tsx",
        '// overflow-x-auto\n/* group-hover:opacity-100 */\nconst a = "";',
      ),
    ).toEqual([]);
  });

  it("reads nothing from another kind of file", () => {
    expect(shapes("x.md", "display: grid")).toEqual([]);
  });
});
