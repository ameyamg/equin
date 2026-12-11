import { describe, expect, test } from "bun:test";
import { loadGoogleFontCatalog } from "./google-font-catalog";
import { buildGoogleFontsUrl } from "./google-fonts-url";

describe("buildGoogleFontsUrl", () => {
  test("a family without opsz is asked for fixed weights", () => {
    expect(buildGoogleFontsUrl("Schibsted Grotesk", undefined)).toBe(
      "https://fonts.googleapis.com/css2?family=Schibsted+Grotesk:wght@400;500;600;700&display=swap",
    );
  });

  test("a family with opsz is asked for its whole optical range", async () => {
    const { opticalSize } = await loadGoogleFontCatalog();
    expect(buildGoogleFontsUrl("Fraunces", opticalSize.get("Fraunces"))).toBe(
      "https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,500;9..144,600;9..144,700&display=swap",
    );
    // Bodoni Moda's weight axis starts at 400 and its opsz is 6..96.
    expect(
      buildGoogleFontsUrl("Bodoni Moda", opticalSize.get("Bodoni Moda")),
    ).toBe(
      "https://fonts.googleapis.com/css2?family=Bodoni+Moda:opsz,wght@6..96,400;6..96,500;6..96,600;6..96,700&display=swap",
    );
  });

  test("weights outside the family's wght axis are not asked for", () => {
    expect(buildGoogleFontsUrl("X", { opsz: [8, 30], wght: [500, 600] })).toBe(
      "https://fonts.googleapis.com/css2?family=X:opsz,wght@8..30,500;8..30,600&display=swap",
    );
    expect(buildGoogleFontsUrl("Y", { opsz: [8, 30], wght: null })).toBe(
      "https://fonts.googleapis.com/css2?family=Y:opsz@8..30&display=swap",
    );
  });
});
