import { describe, expect, test } from "bun:test";
import { decodeText } from "./content";

describe("decodeText", () => {
  test("a part Gmail transcoded to UTF-8 is read as UTF-8, whatever charset it declares", () => {
    const bytes = new TextEncoder().encode("Chers neveux et nièces, à 6");
    expect(decodeText(bytes, 'text/plain; charset="iso-8859-1"')).toEqual({
      content: "Chers neveux et nièces, à 6",
      unknownCharset: null,
    });
  });

  test("bytes that are not UTF-8 are read in the declared charset", () => {
    const latin1 = Uint8Array.from([0x43, 0x61, 0x66, 0xe9]); // "Café" in ISO-8859-1
    expect(decodeText(latin1, "text/plain; charset=ISO-8859-1")).toEqual({
      content: "Café",
      unknownCharset: null,
    });
  });
});
