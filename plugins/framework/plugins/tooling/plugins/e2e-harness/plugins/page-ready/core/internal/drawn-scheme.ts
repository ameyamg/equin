/**
 * Which scheme a page DREW — read back from its colours, not from what it was
 * asked for. A capture forcing light or dark (`?color-scheme=`,
 * primitives/dom/document-scheme) only sets the scheme each scope is stamped
 * with; the colours are the theme's. An app whose theme spells its dark
 * palette for both schemes (Mail, Deploy: `both(...)`, dark only) is stamped
 * light and still draws dark, and a light capture of it came back dark with
 * nothing saying so (ba-1797679079-lxdouz). Such an app now declares it
 * (`defineApp({ colorMode: { only: "dark" } })`) and is never stamped light;
 * this read still catches a theme missing a palette its app did not declare
 * away. Shared by both capture paths, like `flatness`.
 *
 * What is read: the `--background` of the app that covers most of the
 * viewport — on its own theme boundary (`[data-theme-scope="app:<id>"]`),
 * which stamps the scheme its tokens resolve in, so a windowed app over a
 * light desktop is judged by its own colours. No app on screen: `<body>`'s
 * background, the desktop's canvas. Light is a relative luminance of at least
 * {@link LIGHT_LUMINANCE_FLOOR}.
 */
import type { Page } from "playwright";
import { hexColor, type Rgba } from "./flatness";

/**
 * Relative luminance (WCAG) at and above which a background reads as light:
 * 0.18 is mid grey (L* ≈ 50). The app's light backgrounds sit above 0.85, its
 * dark ones below 0.02, so the floor separates them with room either side.
 */
export const LIGHT_LUMINANCE_FLOOR = 0.18;

export interface DrawnScheme {
  scheme: "light" | "dark";
  /** The background read, `#rrggbb`. */
  background: string;
  luminance: number;
  /** Whose background it is: the app (`app:<id>` → `<id>`), or null — the desktop. */
  app: string | null;
  /**
   * The scheme that region is stamped (its nearest `data-color-scheme`
   * carrier). A forced scheme stamps every scope but an app that draws one
   * scheme only (`defineApp({ colorMode: { only } })`), so a stamp other than
   * the one asked for names such an app.
   */
  stamped: "light" | "dark" | null;
}

export async function drawnColorScheme(page: Page): Promise<DrawnScheme> {
  const read = await page.evaluate(() => {
    let scope: Element | null = null;
    let biggest = 0;
    for (const el of document.querySelectorAll('[data-theme-scope^="app:"]')) {
      const box = el.getBoundingClientRect();
      const w = Math.min(box.right, innerWidth) - Math.max(box.left, 0);
      const h = Math.min(box.bottom, innerHeight) - Math.max(box.top, 0);
      const area = Math.max(0, w) * Math.max(0, h);
      if (area > biggest) {
        biggest = area;
        scope = el;
      }
    }
    const css =
      scope === null
        ? getComputedStyle(document.body).backgroundColor
        : getComputedStyle(scope).getPropertyValue("--background").trim();
    // Any CSS colour (oklch, color-mix, named) to sRGB bytes: the canvas API
    // parses it as the page's own CSS does (a value it cannot parse would
    // leave the previous fill: checked first).
    const parsed = CSS.supports("color", css);
    const ctx = document.createElement("canvas").getContext("2d");
    if (ctx === null) throw new Error("drawnColorScheme: no 2d canvas");
    ctx.fillStyle = css;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    const carrier = (scope ?? document.body).closest("[data-color-scheme]");
    const stamp = carrier?.getAttribute("data-color-scheme");
    return {
      css,
      parsed,
      stamped: stamp ?? null,
      rgba: { r: r!, g: g!, b: b!, a: a! },
      app:
        scope === null
          ? null
          : scope.getAttribute("data-theme-scope")!.slice("app:".length),
    };
  });
  const whose =
    read.app === null
      ? "<body>'s background"
      : `app:${read.app}'s --background`;
  if (!read.parsed || read.rgba.a < 255) {
    // Not an opaque colour: the theme contract (every scope resolves an
    // opaque --background; the desktop paints an opaque canvas) is broken.
    throw new Error(
      `drawnColorScheme: ${whose} is not an opaque colour ("${read.css}"), so the scheme the page drew cannot be read`,
    );
  }
  const luminance = relativeLuminance(read.rgba);
  return {
    scheme: luminance >= LIGHT_LUMINANCE_FLOOR ? "light" : "dark",
    background: hexColor(read.rgba),
    luminance,
    app: read.app,
    stamped:
      read.stamped === "light" || read.stamped === "dark" ? read.stamped : null,
  };
}

/**
 * Null when the page drew `wanted`; else what was seen, in words a capture's
 * caller can act on.
 */
export function schemeMismatch(
  wanted: "light" | "dark",
  drawn: DrawnScheme,
): string | null {
  if (drawn.scheme === wanted) return null;
  const who = drawn.app === null ? "the desktop" : `the ${drawn.app} app`;
  if (drawn.stamped !== null && drawn.stamped !== wanted) {
    // The forced scheme reaches every scope but a single-scheme app's.
    return (
      `asked for ${wanted}, but ${who} draws ${drawn.stamped} only (its \`defineApp\` declares ` +
      `\`colorMode: { only: "${drawn.stamped}" }\`): it has no ${wanted} palette to show. ` +
      `Capture it in ${drawn.stamped}.`
    );
  }
  return (
    `asked for ${wanted}, but ${who} drew ${drawn.scheme}: its background is ${drawn.background} ` +
    `(luminance ${drawn.luminance.toFixed(2)}, light from ${LIGHT_LUMINANCE_FLOOR}). ` +
    `It is stamped ${wanted}, so the theme it wears has no ${wanted} palette — ` +
    `most likely a ${drawn.scheme}-only theme spelling its colours with \`both(...)\`. ` +
    `Give that theme a ${wanted} palette, or declare the app \`colorMode: { only: "${drawn.scheme}" }\`.`
  );
}

function relativeLuminance({ r, g, b }: Rgba): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
