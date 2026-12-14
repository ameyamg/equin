// Leaf by contract: string literals and the WHATWG URL API only. No DOM
// globals — the browser boot path, the server's first-frame script and the
// e2e harness all import this.

/**
 * The query flag forcing a document's light/dark. A page opened with
 * `?color-scheme=light` (or `dark`) shows the desktop and every app in that
 * scheme, whatever the colour-mode settings say — for that page only: nothing
 * is written, another tab keeps the user's scheme. It is how a capture (a
 * screenshot, a prototype comparison, a before/after) checks a scheme other
 * than the one the user picked.
 *
 * Fixed themes keep their own scheme (the chrome is graphite in both), and a
 * region that forces one (`<ColorSchemeRegion>`) keeps it.
 */
export const COLOR_SCHEME_PARAM = "color-scheme";

export type DocumentColorScheme = "light" | "dark";

/**
 * The scheme this `location.search`-shaped string (leading `?` or not)
 * forces, or `undefined` when it forces none. A value that names no scheme
 * (`?color-scheme=system`, `?color-scheme=1`) forces none.
 */
export function readDocumentColorScheme(
  search: string,
): DocumentColorScheme | undefined {
  const value = new URLSearchParams(search).get(COLOR_SCHEME_PARAM);
  return value === "light" || value === "dark" ? value : undefined;
}

/**
 * `rawUrl` forcing `scheme`. An absolute URL stays absolute; a path stays an
 * origin-relative path (`pathname + search + hash`). A flag it already
 * carries is overwritten, a query it already has gains `&color-scheme=…`.
 */
export function withColorSchemeFlag(
  rawUrl: string,
  scheme: DocumentColorScheme,
): string {
  const absolute = /^[a-z][a-z0-9+.-]*:/i.test(rawUrl);
  const url = new URL(rawUrl, "http://relative.invalid");
  url.searchParams.set(COLOR_SCHEME_PARAM, scheme);
  return absolute ? url.href : url.pathname + url.search + url.hash;
}
