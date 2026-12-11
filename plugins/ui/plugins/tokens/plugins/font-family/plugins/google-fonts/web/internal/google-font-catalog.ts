import { loadAcrossReachLoss } from "@plugins/framework/plugins/web-sdk/core";

/**
 * The set of families Google Fonts can actually serve.
 *
 * This replaces a hand-maintained denylist of system font names. That filter
 * asked "is this a system font?" — unanswerable, because the set is open: every
 * OS keeps adding names, and the list was already full of near-misses (it had
 * `SF Mono` but not `SFMono-Regular`, `Segoe UI` but not `Segoe UI Emoji`,
 * `Helvetica` but not `Helvetica Neue`). Every miss became a request that
 * Google answered with `400 text/html`, which Chromium blocks as an opaque
 * response (`ERR_BLOCKED_BY_ORB`).
 *
 * Asking the inverse — "is this on Google Fonts?" — has exactly one
 * authoritative answer, and it is a closed set of ~1,900 names. See
 * `scripts/fetch-catalog.ts` for how the snapshot is refreshed.
 */

/**
 * A family's optical-size axis (and its weight axis, null when it has none),
 * recorded by `scripts/fetch-catalog.ts` for the families that have one.
 */
export interface OpticalAxes {
  opsz: readonly [number, number];
  wght: readonly [number, number] | null;
}

interface Catalog {
  generatedAt: string;
  families: string[];
  opticalSize: Record<string, { opsz: number[]; wght: number[] | null }>;
}

/** The JSON spells a range as an array; a range is exactly two numbers, or the snapshot is broken. */
function range(
  family: string,
  axis: string,
  r: number[],
): readonly [number, number] {
  const [min, max] = r;
  if (r.length !== 2 || min === undefined || max === undefined)
    throw new Error(
      `google-fonts catalog: ${family} ${axis} range is not [min, max]: ${JSON.stringify(r)}`,
    );
  return [min, max];
}

/** What the loader needs from the catalog: who Google serves, and who has `opsz`. */
export interface GoogleFontCatalog {
  families: ReadonlySet<string>;
  opticalSize: ReadonlyMap<string, OpticalAxes>;
}

/**
 * Memoize the *promise*, not the resolved value, so concurrent first callers
 * share one load instead of racing two parses. The catalog is ~38 KB of JSON
 * and this plugin contributes `Core.Root` — i.e. it is eager on every boot — so
 * the import is deferred to keep the blob out of the boot bundle entirely.
 * Fonts are inherently async (`display=swap`), so paying a chunk fetch here
 * costs nothing a user can see.
 */
let catalogPromise: Promise<GoogleFontCatalog> | undefined;

export function loadGoogleFontCatalog(): Promise<GoogleFontCatalog> {
  if (catalogPromise === undefined) {
    // Through `loadAcrossReachLoss`, like every chunk the page loads: a
    // navigation cancels the import in flight (Firefox, right after
    // `beforeunload`), and the bare import's rejection was reported as a
    // visitor crash (equin.ai/foundations, report-1794609421-fk1a49).
    catalogPromise = loadAcrossReachLoss(
      () => import("./google-fonts-catalog.json"),
    ).then((mod) => {
      const catalog = mod.default as Catalog;
      return {
        families: new Set(catalog.families),
        opticalSize: new Map(
          Object.entries(catalog.opticalSize).map(([family, a]) => [
            family,
            {
              opsz: range(family, "opsz", a.opsz),
              wght: a.wght === null ? null : range(family, "wght", a.wght),
            },
          ]),
        ),
      };
    });
  }
  return catalogPromise;
}
