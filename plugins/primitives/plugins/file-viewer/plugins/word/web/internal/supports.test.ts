import { describe, expect, test } from "bun:test";
import type { FileSource } from "@plugins/infra/plugins/paths/plugins/file-systems/core";
import { supportsWord } from "./supports";

const onDisk = (path: string): FileSource => ({ fs: "computer", path });

describe("supportsWord", () => {
  test("offers Word's XML documents by name", () => {
    expect(supportsWord(onDisk("/a/Report.DOCX"))).toBe("native");
    expect(supportsWord(onDisk("/a/macro.docm"))).toBe("native");
    expect(supportsWord(onDisk("/a/letter.dotx"))).toBe("native");
  });

  test("not the binary .doc, nor other files", () => {
    expect(supportsWord(onDisk("/a/old.doc"))).toBe(false);
    expect(supportsWord(onDisk("/a/sheet.xlsx"))).toBe(false);
  });
});
