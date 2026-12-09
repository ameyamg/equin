import { describe, expect, it } from "bun:test";
import { matchCodePath, parseFileLinks } from "./parse";

function paths(text: string) {
  return parseFileLinks(text)
    .filter((s) => s.type === "path")
    .map((s) => (s.line != null ? `${s.value}:${s.line}` : s.value));
}

describe("parseFileLinks", () => {
  it("matches relative and home-rooted paths", () => {
    expect(paths("see docs/plugins.md and ~/.zshrc")).toEqual([
      "docs/plugins.md",
      "~/.zshrc",
    ]);
  });

  it("matches an absolute path, line suffix included", () => {
    expect(paths("File: /tmp/equin-promo/equin-promo.webm (16 MB)")).toEqual([
      "/tmp/equin-promo/equin-promo.webm",
    ]);
    expect(paths("/srv/repo/src/a.ts:12")).toEqual(["/srv/repo/src/a.ts:12"]);
  });

  it("leaves the path of a URL inside the URL", () => {
    const segs = parseFileLinks("open https://example.com/a/b.png now");
    expect(segs.map((s) => s.type)).toEqual(["text", "url", "text"]);
    expect(paths("localhost:9000/plugins/foo.ts")).toEqual([]);
  });
});

describe("matchCodePath", () => {
  it.each([
    ["research/foo.md", "research/foo.md", undefined],
    ["/srv/repo/src/a.ts:12", "/srv/repo/src/a.ts", 12],
    [
      "~/Movies/equin/2026-12-09 13.21 Isle — equin (reddit).mp4",
      "~/Movies/equin/2026-12-09 13.21 Isle — equin (reddit).mp4",
      undefined,
    ],
    ["~/Documents/My file.pdf", "~/Documents/My file.pdf", undefined],
    ["~/Documents/Été 2024/relevé.pdf:3", "~/Documents/Été 2024/relevé.pdf", 3],
    ["/Volumes/My Drive/Makefile", "/Volumes/My Drive/Makefile", undefined],
  ])("links %s", (text, path, line) => {
    expect(matchCodePath(text)).toEqual({ path, line });
  });

  it.each([
    "~/Documents/My folder",
    "~/Documents/My folder/",
    "/bin/ls -la /tmp/a.txt",
    "~/run --out a.txt",
    "~/a  b.txt",
    "~/a /b.txt",
    "cd plugins/a.ts",
    "plugins/my file.ts",
    "see /tmp/a.txt",
    "/tmp/*.png",
    "https://example.com/a b.png",
  ])("leaves %s as code", (text) => {
    expect(matchCodePath(text)).toBeNull();
  });
});
