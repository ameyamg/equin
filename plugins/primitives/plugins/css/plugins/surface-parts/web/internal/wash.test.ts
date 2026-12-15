import { readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";
import type { CardWash } from "./parts";

// Every tone of `CardWash`, as a record so a tone added to the type without
// an entry here is a type error.
const TONES: Record<CardWash, true> = {
  live: true,
  attention: true,
  success: true,
  failed: true,
  neutral: true,
  faint: true,
  accent: true,
};

const css = readFileSync(new URL("./parts.css", import.meta.url), "utf8");

describe("Part.Card wash", () => {
  for (const tone of Object.keys(TONES)) {
    // Its token is held by the css-vars-supplied check: a var() no token
    // group supplies fails it.
    test(`${tone} has its rule`, () => {
      const token = `--part-card-wash-${tone}`;
      expect(css).toContain(
        `.part-card[data-wash="${tone}"] { --part-wash: var(${token}); }`,
      );
    });
  }
});
