import { describe, expect, it } from "bun:test";
import { handBuiltShapesOf } from "./hand-built-shape.scan";

const shapes = (path: string, text: string): string[] =>
  handBuiltShapesOf(path, text).map((h) => `${h.shape}@${h.line}`);

describe("handBuiltShapesOf", () => {
  it("reads a stylesheet", () => {
    expect(shapes("x.css", ".a {\n  overflow-x: auto;\n}")).toEqual([
      "sideways-scroll@2",
    ]);
  });

  it("reads the CSS a module carries as strings, at the lines they sit on", () => {
    const ts = [
      "export const CSS = `",
      ".grid{display:grid;grid-template-columns:$" + "{COLS}}",
      ".strip{overflow-x:auto}",
      ".row:hover .x{opacity:1}",
      ".x{opacity:0}",
      "`;",
      'const one = ".a { display: inline-grid }";',
    ].join("\n");
    expect(shapes("x.ts", ts)).toEqual([
      "grid@2",
      "sideways-scroll@3",
      "hover-reveal@4",
    ]);
    expect(
      shapes("y.ts", 'const one = ".a { display: inline-grid }";'),
    ).toEqual(["grid@1"]);
  });

  it("blanks a hole whatever it holds, and reads literals inside it", () => {
    const ts = [
      "const CSS = `.x{opacity:0}",
      ".row:hover $" + "{sel({ a: 1 })} .x{opacity:1}",
      "$" + "{inner(`.strip{overflow-x:auto}`)}`;",
      'const lines = ".a{}\\n.b{}\\n.c{display:grid}";',
    ].join("\n");
    expect(shapes("x.ts", ts)).toEqual([
      "grid@4",
      "sideways-scroll@3",
      "hover-reveal@2",
    ]);
  });

  it("reads no class string and no style object as CSS", () => {
    const tsx = [
      'const a = <div className="grid grid-cols-2 overflow-x-auto" />;',
      "const b = <div style={{ display: 'grid', overflowX: 'auto' }} />;",
      'const c = "opacity-0 group-hover:opacity-100";',
    ].join("\n");
    expect(shapes("x.tsx", tsx)).toEqual([]);
  });
});
