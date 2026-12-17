# apps-core

## An app is authored once, and `Apps.App` takes it whole

An app's id, base path, display name, icon and tile colour live in exactly one
place: `defineApp({ … })` in that app's shell `core/app.ts`
(`icon: symbol("description")`, optional `iconColor: "slate"`). The web barrel
hands the resulting `AppRef` over whole:

```ts
Apps.App({ app: pagesApp, component: PagesLayout })
```

The contribution restates **nothing**: there is no `id`, `path`, `tooltip` or
`icon` prop, so drift has no spelling. Readers still get `entry.icon` (an
`AppIcon`): `Apps.App` derives it from `app.icon` + `app.iconColor`. `Apps.App` is a hand-declared callable (not a
bare `defineRenderSlot`) purely so it can derive the framework-required
contribution id from `app.id` and the icon from the `AppRef`. Consumers read `entry.app.name` /
`entry.app.basePath`; a lower layer that needs an app's name reads it off the
`AppRef` it already holds, never by looking into `apps-core`.

## An app can be unlisted

`defineApp({ listed: false })` keeps an app out of every launcher — the rail,
the app galleries and launcher grids (`isListedApp`), and the installable set
(`installableApp`, which also gives it no manifest at its path) — while it keeps
its URL, its tab and its `app:<id>` scope. For an app opened at its URL by
something outside equin: the menu-bar panel (`menuBarApp`, mounted at
`/home/menu-bar`, inside Home's path — the longest base path wins).

## Every app list has one order: the rail's

`Apps.App` is a render slot, so its order is its authored reorder layout
(`config/apps-core/app.jsonc`). Anything that lists apps — the Home gallery,
the launcher popover, the Desktop's launcher, the menu-bar grid — reads
`useListedApps()`: the listed apps (`useAppListing`) in that order, hidden ones
left out, loading until both are known. Never map `Apps.App.useContributions()`
into a list: its raw registration order is a function of which plugins the page
loaded and when (a `<PluginScope>`'s on-demand plugins land after the page's
own), so the same apps listed in a different order on main's `/demo` and on the
standalone website's live demo. Raw contributions are for lookups by id.

A list of apps drawn as a DataView (Home's gallery, the launcher popover, the
phone Apps sheet, the menu-bar grid) passes `useAppManualOrder()`
(`app-launcher`) as its `manualOrder`: its rows rank by that same order and a
drag moves the app in the `Apps.App` layout (`useReorderMove`, the user
layer), so every list follows. Without it the DataView would keep a
per-view order of its own (`data-view/view-order`) and the lists would drift
apart, as Home and the launcher once did.

## Two kinds of app entry: a tab app, or a surface-mode app

`AppEntry` carries exactly one of two launches (`AppLaunch`, a union tsc keeps
exclusive):

- `component` — a **tab app**: picking it opens (or swaps in) a tab at its base
  path. Every regular app.
- `surfaceMode` — a **surface-mode app**: picking it switches the surface to that
  `Surface.Placement` id. The desktop (`plugins/apps/plugins/desktop`) is one: a
  real app with a name, an icon, launcher presence and its own `app:desktop`
  theme and config scope, whose windows are nevertheless the shell's ordinary
  in-app tabs. It never becomes a tab; its URL is its base path as a **route
  prefix** (below).

Anything tab-side — URL matching, the tab set, what a tab renders — reads
`isTabApp(entry)` (`web/internal/resolve-app.ts`); `matchAppForPath` already
skips surface-mode entries. Activation (`useActivateApp`) runs the mode switch
for the second arm, so the rail, the launcher popover and the Home gallery need
no per-kind code.

## A surface-mode app's URL is a route prefix

While the surface is in a surface-mode app's mode, the address bar is that
app's base path IN FRONT of the focused tab's own URL: `/desktop/agents/c/42`
is the desktop, focused on that conversation's window; bare `/desktop` is the
desktop with no window. So a reload, a bookmark or a link lands back in the
desktop, and the desktop installs and opens from the menu bar like any app
(scope `/desktop`). Design: `research/2026-10-24-global-desktop-url-prefix.md`.

- **Read** — `useInstallRoutePrefixes()` (first thing `AppsLayout` does)
  installs every surface-mode base path as a known prefix
  (`primitives/pane/plugins/route-prefix`); `currentRoutePath()` strips it, so
  nothing below sees it, and `currentRoutePrefix()` says which one the URL
  carries. The pre-boot loader (`web-core/App.tsx`) strips it by shape too.
- **Mode** — `bootTabs`: the URL's prefix names the mode (it wins over the
  persisted one); a bare prefix on a fresh instance boots the empty surface.
  Back/forward re-applies the entry's prefix's mode (`syncModeFromUrl`).
- **Write** — the tabs layer sets the active prefix from the requested mode;
  the shell history adapter writes it in front of every URL, a mode switch
  re-writes the current entry in place (`reproject`, a replace), and
  `openInBrowserTab` puts it in front of an in-app path.
- **Pairing** — `routePrefixForMode` / `surfaceModeForPrefix` derive it from
  the `Apps.App` entries: the prefix is the app's `defineApp` base path.

## A surface mode can own the frame

A `PlacementDef` with `ownsChrome` (solo, the desktop) draws its own frame: the
layout then mounts no tab bar, the rail framing renders no rail
(`RailFramingProps.showRail` — the body stays at the same tree position, so no
keep-alive tab remounts), and the global action bar floats as its dot. One
capability (`placementOwnsChrome`) decides all three, so they cannot disagree.

## A surface mode can allow an empty surface

A `PlacementDef` with `allowsEmpty` (the desktop) lets the tab set go to zero:
closing the last tab leaves no tab, `focusedTabId` is `undefined`, no pane store
is live and the address bar is bare `/` (which the apps layout's home
canonicalization leaves alone while `peekSurfaceEmpty()`). Every other mode keeps
at least one tab: closing the last one, or switching to such a mode from an
empty surface, seeds the composition's home app. With no tab, `navigate()` and an
app pick open a new tab instead of re-routing one. Opens that go through the
live pane store (`useOpenPane` in global chrome, `openPane`, `restoreRoute`)
work too: while the surface is empty the live store is an **empty-surface
store** based at the home app, and the first route it receives becomes a new
focused tab (a pane homed in another app goes through `navigate()` instead). Picking a surface-mode app
from the home app consumes the home tab (`useActivateApp`), so the gallery's
Desktop tile opens a clear desktop. Its activation is a link to its base path,
so ⌘/middle-click opens a desktop in a new browser tab.

## App families: apps that are data

`Apps.AppFamily` declares apps known only at run time (the registered
external projects): a compiled **host** app (an ordinary `Apps.App`, usually
`listed: false`) and the component every **member** renders with. The
server half (`Apps.AppFamily` in `server/`) says what the members are now
(`members()`, `watch(onChange)`); apps-core serves them all as one
boot-critical value (`apps-core.family-members`).

- A member says only `{ key, name, icon, iconColor?, opensContent? }`. Its id
  (`<family>.<key>`) and base path (`<host base path>/<key>`) are derived
  (`familyMemberApp`), so it can never claim another app's id or a path
  outside its host.
- `useApps()` is the one read of the app set: the compiled apps plus every
  member. The public `Apps.App` has no `useContributions`, so a reader cannot
  miss the members; on the server, `knownApps()` is the same set
  (`declaredApps()` stays the compiled, build-time set: document heads, which
  answer a member's path through its host's longest prefix).
- Lists draw a member at its host's place in the `Apps.App` layout, and
  dragging one moves the host (members have no layout key of their own).
- Tabs: a member's tab whose member is gone is handed to the host under the
  member's path (`<key>/…`, so the host can say what is missing); a host tab
  whose path names a member that became known (the first render before the
  members arrive, a project registered while its URL is open) moves to it.
- A member may **open content** instead of a tab: the server half marks it
  `opensContent` and the family's web half declares `contentPage(key)` (a
  `ContentPath`); the member's entry then carries `opensContent`, and
  `useActivateApp` opens that page top-level in a new browser tab
  (`useAppContentLaunch`, shared by the menu-bar grid, which opens it through
  its helper). Where the content host is out of reach the pick falls back to
  the member's tab. For a page that must run cross-origin isolated (a
  project's threaded game), which no frame inside equin can be.
- A member has no panes of its own (the pane router matches compiled base
  paths): its page is the host's component under the member's app id.

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: App switcher rail. Wraps per-app shells; plugins contribute via Apps.App, and app families (Apps.AppFamily: a compiled host app whose members are data read at run time, each its own app) via Apps.AppFamily. useApps() is the one read of the app set (compiled apps plus every family's current members, kept by a Core.Root feed of apps-core.family-members and seeded from the boot snapshot, so readers need no live stack); the raw Apps.App read stays inside apps-core. Every app the browser registers, readable on the server: declaredApps() — each Apps.App contribution of the plugins the backend's composition loads: whole AppRef (id, name, base path, icon, tile colour) and its launch kind (tab or surface mode), generated at build time from the web contributions; declaredAppPlugins() — the same, each with the web plugin that contributes it; addressRoot() — the home app's base path when the composition serves it at / (homeAtRoot), the prefix every address it hands out drops. App families (Apps.AppFamily: apps that are data — a compiled host app plus members read at run time, each { key, name, icon }, its id <family>.<key> and base path <host>/<key> derived): their members served live as apps-core.family-members (boot-critical), knownApps() — the declared apps plus every family's current members — and knownApp(id), which reads only the family the id belongs to.
- Load-bearing: yes
- Web:
  - Slots:
    - `Apps.App`
    - `Apps.AppFamily`
    - `Apps.RailFraming`
    - `Apps.Surface`
    - `Apps.TabBar`
    - `Apps.TabBarActions`
    - `Apps.Overlay`
  - Slot contributors: 34 contributors — full list in [REFERENCE.md](./REFERENCE.md)
    - `Apps.App` ×27
    - `Apps.Overlay` ×2
    - `Apps.AppFamily` ← `apps.projects.shell`
    - `Apps.RailFraming` ← `apps-core.app-rail-framing`
    - `Apps.Surface` ← `apps-core.surface`
    - `Apps.TabBarActions` ← `shell.global-action-bar`
    - `Apps.TabBar` ← `apps-core.tab-bar`
  - Contributes: `Core.Root` → `AppFamilyFeed`
  - Uses:
    - `audience.useAudience`
    - `network/live.useLive`
    - `network/live/live-state.combineResources`
    - `network/live/live-state.foldResource`
    - `network/live/live-state.getNotificationsClient`
    - `network/live/live-state.mapResource`
    - `network/live/live-state.ResourceResult`
    - `primitives/css/script-var.defineScriptVar`
    - `primitives/pane.currentRoutePath`
    - `primitives/pane.stripBasePath`
    - `primitives/pane.useSurfaceAppId`
    - `primitives/pane/route-prefix.setAddressRoot`
    - `primitives/pane/route-prefix.setRoutePrefixes`
    - `primitives/slot-render.defineRenderSlot`
    - `primitives/slot-render.RenderSlot`
    - `reorder.isNodeData`
    - `reorder.useReorderedEntries`
  - Exports (types):
    - `ActiveApp`
    - `AppEntry`
    - `AppFamilyContribution`
    - `AppLaunch`
    - `AppListing`
    - `HomeApp`
    - `OverlayContribution`
    - `Placement`
    - `RailFramingContribution`
    - `RegisteredAppFamily`
    - `ResolvedApp`
    - `SurfaceContribution`
    - `TabBarContribution`
  - Exports (values):
    - `appRailWidthVar`
    - `Apps`
    - `familyFallbackFor`
    - `homeApp`
    - `isTabApp`
    - `matchAppForPath`
    - `resolveAppForPath`
    - `routePrefixForMode`
    - `setFocusedApp`
    - `surfaceModeForPrefix`
    - `useActiveApp`
    - `useAppFamilies`
    - `useAppListing`
    - `useApps`
    - `useCurrentAppId`
    - `useFamilyMembersByHost`
    - `useFocusedAppId`
    - `useHomeApp`
    - `useInstallRoutePrefixes`
    - `useListedApps`
    - `usePathname`
- Server:
  - Contributes: `resource.declare` "apps-core.family-members"
  - Uses: `network/live.serveValue`
  - Exports (types):
    - `AppFamilyEntry`
    - `DeclaredAppOf`
  - Exports (values):
    - `addressRoot`
    - `Apps`
    - `declaredAppPlugins`
    - `declaredApps`
    - `knownApp`
    - `knownApps`
  - Resources: `apps-core.family-members` (push, notified, whole: one entry per Apps.AppFamily the composition declares — fixed at build time, a handful)
- Core:
  - Uses:
    - `framework/product-name.PRODUCT_NAME`
    - `network/live.liveValue`
    - `packages/list-bound.wholeList`
    - `primitives/avatar.AVATAR_COLOR_NAMES`
    - `primitives/pane.AppRef`
    - `primitives/pane.memberBasePath`
  - Exports (types):
    - `AppDeclaration`
    - `AppEntry`
    - `AppEntrySpec`
    - `AppFamilyMember`
    - `AppFamilyMembers`
    - `AppLaunch`
    - `PhoneButtonMode`
    - `Placement`
    - `RailFramingProps`
  - Exports (values):
    - `APP_RAIL_WIDTH`
    - `AppFamilyMemberKeySchema`
    - `appFamilyMembers`
    - `AppFamilyMemberSchema`
    - `AppFamilyMembersSchema`
    - `documentTitle`
    - `familyMemberApp`
    - `familyMemberId`
    - `familyMemberKey`
    - `familyMemberPath`
- Cross-plugin:
  - Imported by: 74 plugins — full list in [REFERENCE.md](./REFERENCE.md)
    - `apps` ×37
    - `apps-core` ×18
    - `ui` ×6
    - `companions` ×4
    - `config_v2` ×2
    - `hints` ×2
    - `debug/icons`
    - `network/live/boot-snapshot`
    - `plugin-meta/exhibits`
    - `reports/main-thread-stall`
    - `shell/global-action-bar`
- Exemptions:
  - Exempts itself from:
    - `surface-parts/no-spacing-in-feature` — `.` (debt)
    - `networking/no-page-transport` — `web/internal/app-families.tsx` (sanctioned)
  - Exempted by:
    - `apps-core/layout` (0 debt)
    - `primitives/pane/back-claim` (0 debt)
- Test helpers:
  - Web: `@plugins/apps-core/web/testing`
    - `getFocusedAppId`
- Sub-plugins:
  - **`app-category`** — App categories, web half: each app's category as a `tag` field of every list of apps (group, sort and filter by it — grouping nests along the tree), a Change category action on every app of an app…
  - **`app-embed`** — <AppEmbed app? route? onLeave? fills? onTitleChange? place? />: the app rendered in-process inside its own box — an embedded tab set (TabsProvider embedded: seeded from the page URL's place, else…
  - **`app-icon`** — Canonical, serializable app-icon descriptor (a Material Symbols glyph now, image variant later), drawn by the icons primitive.
  - **`app-launcher`** — The app brand every app shell draws (AppShell.Brand): the launcher — the current app's own mark — click for the composition's home app (the app gallery on main), hover or ArrowDown for a grid of…
  - **`app-manifest`** — Makes every listed app installable as its own OS app: serves GET /api/apps/:appId/manifest.webmanifest (id / start_url / scope = the app's base path, its tile colour, its icon PNGs) from the…
  - **`app-preload`** — Starts the active app's code downloading at t0: a DocumentHead.Fragment that puts, per app base path, a <link rel=modulepreload> for every module of that app's deferred plugins — read from the…
  - **`app-rail`** — App rail: the far-left icon strip that switches the focused tab between apps, deriving its own active-app highlight and chrome theme scope.
  - **`app-rail-framing`** — App-rail framing region (rail / hidden). Contributes its variant-region host into Apps.RailFraming.
  - **`app-usage`** — Records per-app usage from the browser — a launch whenever the focused app changes to another, active time while the app is focused, the page visible, the window focused and the user not idle for 5…
  - **`chrome-theme`** — The app chrome's fixed theme (graphite): the rail, tab bar, action bar and toasts wear it whichever app is focused, so the frame stays the same while the app inside changes.
  - **`layout`** — Apps layout: the Core.Root composition wiring the tab bar, rail framing, and surface together, with the default-app redirect and document-title sync.
  - **`pane-morph`** — The pane → app morph: a pane's cross-app Expand ("Open in <App>") runs as a view transition in which the pane grows from its box into the leaf pane of the app that replaces this one — the old app…
  - **`phone-actions`** — The phone action button: on a phone (below 768px), a floating button the thumb can reach — dragged anywhere, snapping to the nearer side edge, its place remembered and kept on screen as the window…
  - **`surface`** — Generic surface dispatcher: renders every open tab at once under the ONE surface mode (docked / windows / solo) selected from the Surface.Placement registry, so the modes are mutually exclusive.…
  - **`tab-bar`** — App tab bar: the top tab strip with per-tab titles, overflow collapse, drag reorder/tear-off, and the new-tab/new-window + button.
  - **`tab-origin`** — Which browser tab raised something, in words: useTabOrigin(stamp) reads a stamped tab id and page URL as this tab, or another one — the app its page belongs to (the menu-bar panel included) and…
  - **`tab-surface`** — Per-tab surface render core: TabSurface mounts a tab's PaneSurfaceProvider and reports its leaf title; AppTabsBody is the keep-alive fallback body that stacks every open tab. resident={false}…
  - **`tabs`** — Tab manager for the app switcher: the open-tab set, focus model, cross-app navigate(), the focused-placement module store, which tabs stay mounted (useResidentTabs: those on screen plus the most…
  - **`theme-scope`** — Theme-scope helpers: the single definition of the focused full-surface app's theme scope, which decides the document's light/dark and canvas (never the :root tokens, always the desktop's)…

<!-- AUTOGENERATED:END -->
