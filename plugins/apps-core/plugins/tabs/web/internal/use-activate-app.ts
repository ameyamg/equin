import { useSurfaceTabId } from "@plugins/primitives/plugins/scope/plugins/surface-id/web";
import {
  peekNavigatorColumn,
  useAppNavBoundary,
  useOpenPane,
} from "@plugins/primitives/plugins/pane/web";
import type {
  Activation,
  LinkTarget,
} from "@plugins/primitives/plugins/link-gesture/core";
import { openInBrowserTab } from "@plugins/primitives/plugins/link-gesture/web";
import { useTransport } from "@plugins/primitives/plugins/networking/web";
import { contentUrlOver } from "@plugins/infra/plugins/endpoints/web";
import { useApps, useHomeApp, type ActiveApp } from "@plugins/apps-core/web";
import { useTabs } from "./use-tabs";
import {
  placementSwitcherPickMode,
  usePlacementRegistry,
} from "./placement-registry";

/**
 * Where an app that opens content (`AppEntry.opensContent`, a project's game)
 * opens: the absolute URL of its page on the content host — or null for an
 * app that opens a tab, and for one whose content this page cannot reach
 * (no content host here, no machine to serve it): its tab is then where a
 * pick goes, and its page says why. The one answer `useActivateApp` and the
 * menu-bar grid (which opens tiles through its native helper) share.
 */
export function useAppContentLaunch(): (
  entry: Pick<ActiveApp, "opensContent">,
) => string | null {
  const transport = useTransport();
  return (entry) => {
    if (entry.opensContent === undefined) return null;
    const url = contentUrlOver(transport, entry.opensContent);
    return url.kind === "ready" ? url.url : null;
  };
}

/**
 * For a surface that opens apps by id straight into tabs (the desktop's
 * launcher and shelf, where a new tab is a window): opens `appId`'s content
 * page in a new browser tab and answers true when the app is one that opens
 * content (`useAppContentLaunch`), else answers false and the caller opens
 * its tab as usual.
 */
export function useOpenAppContent(): (appId: string) => boolean {
  const apps = useApps();
  const contentLaunch = useAppContentLaunch();
  return (appId) => {
    const entry = apps.find((a) => a.id === appId);
    const content = entry === undefined ? null : contentLaunch(entry);
    if (content === null) return false;
    openInBrowserTab(content);
    return true;
  };
}

/**
 * Switch to an installed app, exactly as every app switcher does: a
 * surface-mode app (the desktop) switches the surface to its mode; in a mode
 * that declares where a switcher's picks open (the desktop → solo,
 * `switcherPickMode`), a switcher outside every tab opens the app in a new tab
 * under that mode; any other app swaps in place in the tab
 * the switcher is drawn in — its own surface tab (a Home window, an app's
 * header), or the focused tab for chrome outside any surface (the app rail).
 *
 * The one statement of "activate an app entry", shared by the rail, the
 * launcher popover and the Home gallery so they cannot disagree about which
 * tab a pick lands in.
 *
 * Returns an {@link Activation}: a tab app is a LINK
 * to its base path, so a middle- / ⌘-click on it opens the app in a new
 * browser tab. Spread it with `activationProps`, or hand it to a DataView's
 * `rowActivation`. A surface-mode app switches the mode of the tab set the
 * switcher is drawn in (`useTabs()` — inside an `AppEmbed`, the embed's own);
 * inside an `AppNavBoundary` (an in-process app embed) a tab app's switch is
 * the boundary's, so a switcher drawn in an embed never swaps the host's tab.
 *
 * ⌥/Alt-click (`gesture.keepOthers`, "keep the others") on a tab app opens it
 * BESIDE what is on screen instead of in its place: the app's navigator column
 * (its one `opensInPlace` pane — the pages tree, the prototype gallery) is
 * inserted as a Miller column after the caller's pane (the last one, from
 * chrome outside every pane). An app opts in by declaring its navigator
 * column; one with none switches as a plain click does.
 */
export function useActivateApp(): (
  entry: Pick<ActiveApp, "id" | "surfaceMode" | "app" | "opensContent">,
) => Activation {
  const contentLaunch = useAppContentLaunch();
  const {
    tabs,
    focusedTabId,
    mode: currentMode,
    replaceTabApp,
    openTab,
    closeTab,
    setMode,
  } = useTabs();
  const placements = usePlacementRegistry();
  const ownTabId = useSurfaceTabId();
  const boundary = useAppNavBoundary();
  const home = useHomeApp();
  const openPane = useOpenPane();
  // A tab app's switch, unless ⌥ asks for it beside what is on screen and the
  // app has a navigator column to open there. Looked up at click time: the
  // pane registry fills as the deferred tier loads.
  const besideOr = (
    entry: Pick<ActiveApp, "app">,
    switchApp: () => void,
  ): LinkTarget => ({
    open: (gesture) => {
      const column = gesture.keepOthers
        ? peekNavigatorColumn(entry.app.id)
        : null;
      if (column === null) switchApp();
      else openPane.to(column, {}, { mode: "push" }).open(gesture);
    },
    href: () => entry.app.basePath,
  });
  return (entry) => {
    // An app that is a page on the content host (a project's game) opens it
    // top-level in a new browser tab — the only place it can run cross-origin
    // isolated. Every gesture opens it there; this tab stays as it is.
    const content = contentLaunch(entry);
    if (content !== null)
      return {
        open: () => openInBrowserTab(content),
        href: () => content,
      };
    const tabId = ownTabId ?? focusedTabId;
    // A surface-mode app switches this page's surface to its mode; its URL is
    // its base path as a route prefix (bare `/desktop`: that mode, nothing
    // open), so ⌘/middle-click opens it fresh in a new browser tab. Picked from
    // the home app (the gallery), it is also what the gallery tab was open
    // for — the tab is consumed, as a tab app's pick swaps it in place — so the
    // desktop opens clear rather than holding a Home window.
    const mode = entry.surfaceMode;
    if (mode !== undefined)
      return {
        open: () => {
          setMode(mode);
          const launchedFrom = tabs.find((t) => t.tabId === tabId);
          if (
            launchedFrom !== undefined &&
            home.kind === "app" &&
            launchedFrom.appId === home.app.id
          ) {
            closeTab(launchedFrom.tabId);
          }
        },
        href: () => entry.app.basePath,
      };
    // Inside an embed a tab app's pick is the boundary's: checked before
    // anything that would drive the host's tabs.
    if (boundary !== null)
      return besideOr(entry, () => boundary(entry.app.basePath));
    return besideOr(entry, () => {
      // A switcher outside every tab (the desktop's top-left launcher) in a
      // mode that declares where its picks open (the desktop: solo) opens the
      // app in a new tab and switches the surface there — as a window's own
      // full-screen button does, so leaving that mode finds the app among the
      // others. Read at click time: the surface has registered by then.
      const pickMode =
        ownTabId === undefined
          ? placementSwitcherPickMode(placements.peek(), currentMode)
          : undefined;
      if (pickMode !== undefined) {
        openTab(entry.id);
        setMode(pickMode);
      } else if (tabId === undefined) {
        // An empty surface (the desktop, every window closed) has no tab to
        // swap: the pick opens one.
        openTab(entry.id);
      } else replaceTabApp(tabId, entry.id);
    });
  };
}
