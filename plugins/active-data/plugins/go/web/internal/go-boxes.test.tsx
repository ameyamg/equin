import { describe, expect, it } from "bun:test";
import { createEditor } from "lexical";
import { renderToStaticMarkup } from "react-dom/server";
import { setBoxes, useBoxLines } from "./go-boxes";

// A static render to HTML (react-dom/server, never hydrated) reads the store
// as it stands.
describe("useBoxLines under a server render", () => {
  function Probe({ editor }: { editor: ReturnType<typeof createEditor> }) {
    const lines = useBoxLines(editor, "close-1");
    return <i>{lines ? lines.join(",") : "inline"}</i>;
  }

  it("reads inline before any box is published", () => {
    expect(renderToStaticMarkup(<Probe editor={createEditor()} />)).toBe(
      "<i>inline</i>",
    );
  });

  it("reads the box's lines the store holds", () => {
    const editor = createEditor();
    setBoxes(editor, new Map([["close-1", ["a", "b"]]]));
    expect(renderToStaticMarkup(<Probe editor={editor} />)).toBe("<i>a,b</i>");
  });
});

describe("setBoxes", () => {
  it("keeps an unchanged box's lines array", () => {
    const editor = createEditor();
    let seen: readonly string[] | null = null;
    function Probe() {
      seen = useBoxLines(editor, "close-1");
      return null;
    }
    setBoxes(editor, new Map([["close-1", ["a", "b"]]]));
    renderToStaticMarkup(<Probe />);
    const first = seen;
    setBoxes(
      editor,
      new Map([
        ["close-1", ["a", "b"]],
        ["close-2", ["c"]],
      ]),
    );
    renderToStaticMarkup(<Probe />);
    expect(seen).toBe(first);
  });
});
