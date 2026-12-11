import { describe, expect, test } from "bun:test";
import { artistKey } from "./artist-key";

describe("artistKey", () => {
  test("case, accents and punctuation fold together", () => {
    expect(artistKey("Daft Punk")).toBe("daft punk");
    expect(artistKey("  daft-punk ")).toBe("daft punk");
    expect(artistKey("Beyoncé")).toBe(artistKey("Beyonce"));
  });
  test("non-latin letters are kept", () => {
    expect(artistKey("久石譲")).toBe("久石譲");
  });
  test("a name of punctuation only is empty", () => {
    expect(artistKey("—")).toBe("");
  });
});
