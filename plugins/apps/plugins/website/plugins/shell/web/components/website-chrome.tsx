import type { ReactNode } from "react";
import { PaneChrome, type AnyPane } from "@plugins/primitives/plugins/pane/web";
import { Theme } from "@plugins/primitives/plugins/css/plugins/theme-boundary/web";
import { subThemeScope } from "@plugins/primitives/plugins/css/plugins/ui-kit/core";
import type { SubTheme } from "@plugins/ui/plugins/theme-engine/core";
import { equinDocumentTheme } from "../internal/theme";
import { WebsitePageKeyProvider } from "../internal/section-reach";
import { WebsitePage } from "./website-page";

/**
 * The one chrome every website pane wears: the shared site header above, the
 * page's bands, the site's page end (`Website.PageEnd`: the Try it band), then
 * the site footer.
 *
 * It exists so a new page costs a `WebsiteChrome` and nothing else — the header
 * is borrowed by naming `actions: WebsiteHeader` on the pane, and the footer
 * comes from being inside this. A pane that reached for `PaneChrome` directly
 * would be a page missing its footer, and nothing would say so.
 *
 * It is also where a page takes on the site's page sizes: the whole pane —
 * header included — wears the `equin-document` sub-theme, while a popup opened
 * from it (the Improve panel, the header's `⋯`) goes back to the app's standard
 * UI sizes.
 *
 * The header floats over the top of the page (`floatingHeader`): clear while
 * the reader is at the top, so the hero's glow runs up behind the wordmark and
 * the nav as the design draws it, and masked with its rule once the page
 * scrolls under it. A page whose own picture runs under the header (the
 * Foundations iceberg) dresses it for that picture: `headerTheme`, which it may
 * change as it scrolls, and `headerGlass`, a frosted bar.
 */
export function WebsiteChrome({
  pane,
  headerTheme,
  headerGlass,
  ownScroll,
  pageEnd = true,
  children,
}: {
  pane: AnyPane;
  /** The sub-theme the floating header wears (`PaneChrome headerTheme`). */
  headerTheme?: SubTheme;
  /** Frost the header once content scrolls under it (`PaneChrome headerGlass`). */
  headerGlass?: boolean;
  /**
   * The page's scroller is owned by the scroll owner (`PaneChrome
   * ownScroll`): a page that re-lays itself out around what the reader
   * opened keeps that still with `scrollOwnerOf(el).actOn`. Compensates for:
   * rollout — goes with `Scroll`'s `own` (plan task 11, task-1797374152-yska1m).
   */
  ownScroll?: boolean;
  /**
   * End the page on the site's page end (`Website.PageEnd`, the Try it band).
   * `false` only for a page whose own end already is that invitation: the
   * homepage (Try it is one of its sections) and Download (the way in itself)
   * — and Privacy, small print rather than a reading page.
   */
  pageEnd?: boolean;
  children: ReactNode;
}) {
  return (
    // Its type is drawn with grayscale antialiasing by the theme's own
    // `fontSmoothing` (`internal/theme.ts`), which every boundary inside keeps.
    <Theme
      name={subThemeScope(equinDocumentTheme)}
      surface="canvas"
      className="h-full"
    >
      <PaneChrome
        pane={pane}
        floatingHeader
        headerGlass={headerGlass}
        ownScroll={ownScroll}
        // The header's items are the site's pages, so what does not fit (on a
        // phone, nearly all of them) is the site's menu: a ☰, not a `⋯`.
        headerOverflow="menu"
        headerTheme={headerTheme && subThemeScope(headerTheme)}
      >
        <WebsitePageKeyProvider pane={pane}>
          <WebsitePage pageEnd={pageEnd}>{children}</WebsitePage>
        </WebsitePageKeyProvider>
      </PaneChrome>
    </Theme>
  );
}
