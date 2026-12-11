import { describe, expect, test } from "bun:test";
import { FONT_IMPORT_RE, fontDataUrl, fontModuleCode } from "./font-import";

describe("font-import", () => {
  test("matches font files only, query-free", () => {
    expect(FONT_IMPORT_RE.test("/a/nasin-nanpa.otf")).toBe(true);
    expect(FONT_IMPORT_RE.test("/a/x.WOFF2")).toBe(true);
    expect(FONT_IMPORT_RE.test("/a/x.otf?url")).toBe(false);
    expect(FONT_IMPORT_RE.test("/a/x.png")).toBe(false);
  });

  test("a data: URL of the font's type", () => {
    expect(fontDataUrl("x.woff2", new Uint8Array([1, 2, 3]))).toBe(
      "data:font/woff2;base64,AQID",
    );
  });

  test("the module carries the CSS format hint", () => {
    expect(fontModuleCode("x.otf", '"u"')).toBe(
      'export default Object.freeze({ src: "u", format: "opentype" });\n',
    );
  });
});
