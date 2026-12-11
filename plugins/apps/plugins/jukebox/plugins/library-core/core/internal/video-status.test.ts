import { describe, expect, it } from "bun:test";
import { isDeadVideo, resolveVideoStatus } from "./video-status";

describe("resolveVideoStatus", () => {
  it("lets oEmbed's gone win over the player", () => {
    expect(resolveVideoStatus({ player: "ok", oembed: "gone" })).toBe("gone");
  });
  it("prefers the player over oEmbed otherwise", () => {
    expect(resolveVideoStatus({ player: "not-embeddable", oembed: "ok" })).toBe(
      "not-embeddable",
    );
  });
  it("falls back to oEmbed, then to nothing", () => {
    expect(resolveVideoStatus({ player: null, oembed: "ok" })).toBe("ok");
    expect(resolveVideoStatus({ player: null, oembed: null })).toBeNull();
  });
});

describe("isDeadVideo", () => {
  it("is true only for gone and not-embeddable", () => {
    expect(isDeadVideo("gone")).toBe(true);
    expect(isDeadVideo("not-embeddable")).toBe(true);
    expect(isDeadVideo("ok")).toBe(false);
    expect(isDeadVideo(null)).toBe(false);
  });
});
