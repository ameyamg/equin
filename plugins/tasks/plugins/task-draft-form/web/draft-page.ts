import { createContext, useContext } from "react";
import type { UiContextMeta } from "@plugins/primitives/plugins/ui-context/core";
import type { PageView } from "@plugins/primitives/plugins/dom/plugins/input-mode/core";
import { readPageView } from "@plugins/primitives/plugins/dom/plugins/input-mode/web";

/**
 * How an element of the draft's page is picked:
 *
 * - `in-page` — the page is THIS document, so the element picker arms its
 *   overlay right here;
 * - `remote` — the page is elsewhere (another browser tab), and `pick()` asks
 *   whoever can reach it for the picked element's metadata.
 */
export type DraftPagePicker =
  { kind: "in-page" } | { kind: "remote"; pick: () => Promise<UiContextMeta> };

/**
 * What a filed task records of its page: the URL, and how the page was drawn
 * (phone layout or not, real phone or Mobile view, the viewport) — `null`
 * when the reader cannot see it (a companion about another tab).
 */
export interface FiledPage {
  url: string;
  view: PageView | null;
}

/**
 * The page a task draft is about: the screen the agent is told it concerns.
 *
 * - `read` — reads that page's URL and view; called when the draft opens (the
 *   popover snapshots it) or is filed, never while rendering. `null`: the draft
 *   is about no page (the menu-bar tray), so the filed task carries none.
 * - `picker` — how an element of that page is picked, or `null` when none can
 *   be: the contributed prose actions that pick (the element picker) render
 *   only when there is one.
 */
export interface DraftPage {
  read: (() => FiledPage) | null;
  picker: DraftPagePicker | null;
}

/**
 * The default: the draft is about the page it is drafted on — this document's
 * URL and how it is drawn, its elements picked in place. What every surface inside the app gets
 * without saying anything.
 */
const THIS_DOCUMENT: DraftPage = {
  read: () => ({ url: window.location.href, view: readPageView() }),
  picker: { kind: "in-page" },
};

/** A draft about no page: no URL to attach, nothing to pick. */
export const NO_DRAFT_PAGE: DraftPage = { read: null, picker: null };

const DraftPageContext = createContext<DraftPage>(THIS_DOCUMENT);

/**
 * Declares the page every task draft below is about, for a surface that is not
 * itself that page — a companion about another tab, or about none
 * (`NO_DRAFT_PAGE`).
 */
export const DraftPageProvider = DraftPageContext.Provider;

/** The page the drafts here are about (this document unless a provider says otherwise). */
export function useDraftPage(): DraftPage {
  return useContext(DraftPageContext);
}
