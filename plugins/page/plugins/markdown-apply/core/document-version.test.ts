import { describe, expect, test } from "bun:test";
import { documentVersion } from "./document-version";

describe("documentVersion", () => {
  test("is stable for the same root and document", () => {
    expect(documentVersion("block-a", "x\ny")).toBe(
      documentVersion("block-a", "x\ny"),
    );
    expect(documentVersion("block-a", "x")).toMatch(/^v[0-9a-f]{12}$/);
  });

  test("changes with the document", () => {
    expect(documentVersion("block-a", "x")).not.toBe(
      documentVersion("block-a", "x "),
    );
  });

  test("differs between roots, even both empty", () => {
    expect(documentVersion("block-a", "")).not.toBe(
      documentVersion("block-b", ""),
    );
  });
});
