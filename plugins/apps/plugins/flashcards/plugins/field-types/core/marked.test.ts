import { describe, expect, test } from "bun:test";
import { markedPlainText, parseMarked } from "./marked";

describe("parseMarked", () => {
  test("bold, line breaks and entities become runs", () => {
    const parsed = parseMarked("<b>p &gt; c</b> then<br>x &lt; y &amp; z");
    expect(parsed).toEqual({
      ok: true,
      runs: [
        { kind: "text", text: "p > c", bold: true },
        { kind: "text", text: " then", bold: false },
        { kind: "br" },
        { kind: "text", text: "x < y & z", bold: false },
      ],
    });
  });

  test("a < that starts no tag is a character", () => {
    const parsed = parseMarked("stop at p < 0.05, <b>lr < 2/λ</b>");
    expect(parsed.ok && markedPlainText(parsed.runs)).toBe(
      "stop at p < 0.05, lr < 2/λ",
    );
  });

  test("a bare ampersand is a character", () => {
    const parsed = parseMarked("Q & A");
    expect(parsed.ok && markedPlainText(parsed.runs)).toBe("Q & A");
  });

  test("any other tag is refused", () => {
    for (const bad of [
      "<i>x</i>",
      "a <script>",
      "x_<t",
      "<b>a",
      "a</b>",
      "<b><b>a</b></b>",
    ])
      expect(parseMarked(bad).ok).toBe(false);
  });

  test("<br/> and <br /> are line breaks", () => {
    const parsed = parseMarked("a<br/>b<br />c");
    expect(parsed.ok && parsed.runs.filter((r) => r.kind === "br").length).toBe(
      2,
    );
  });
});

describe("parseMarked with formulas", () => {
  test("a formula is a run, bold where the text around it is", () => {
    expect(parseMarked(String.raw`<b>\(4d^2\)</b>, x &lt; \(a<b\)`)).toEqual({
      ok: true,
      runs: [
        { kind: "math", tex: "4d^2", display: false, bold: true },
        { kind: "text", text: ", x < ", bold: false },
        { kind: "math", tex: "a<b", display: false, bold: false },
      ],
    });
  });

  test("an unclosed formula is refused", () => {
    expect(parseMarked(String.raw`\(4d^2`).ok).toBe(false);
  });
});
