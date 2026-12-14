import {
  readDocumentColorScheme,
  withColorSchemeFlag,
  type DocumentColorScheme,
} from "../../core";

// `null` = read, and this document forces no scheme; `undefined` = not read yet.
let resolved: DocumentColorScheme | null | undefined;

/**
 * The scheme THIS document was opened forcing (`?color-scheme=…`), or
 * `undefined` when it follows the colour-mode settings.
 *
 * Read ONCE, on first call, and kept for the document's lifetime: the pane
 * store rebuilds every URL it writes from the route alone, so the query is
 * gone after the first navigation, and the page must not flip back to the
 * user's scheme mid-capture. The flag is a fact about how the document was
 * OPENED.
 */
export function documentColorScheme(): DocumentColorScheme | undefined {
  resolved ??=
    typeof window === "undefined"
      ? null
      : (readDocumentColorScheme(window.location.search) ?? null);
  return resolved ?? undefined;
}

/**
 * `path` carrying this document's forced scheme, if it has one — for a URL
 * that opens another document of this app inside this one (a frame), so a
 * capture forced light sees its frames light too. Unchanged otherwise.
 */
export function withDocumentColorScheme(path: string): string {
  const scheme = documentColorScheme();
  return scheme === undefined ? path : withColorSchemeFlag(path, scheme);
}
