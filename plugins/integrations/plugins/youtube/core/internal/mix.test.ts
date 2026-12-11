import { describe, expect, test } from "bun:test";
import { youtubeMixList } from "./mix";

describe("youtubeMixList", () => {
  test("is RD + the seed video id", () => {
    expect(youtubeMixList("dQw4w9WgXcQ")).toBe("RDdQw4w9WgXcQ");
  });
});
