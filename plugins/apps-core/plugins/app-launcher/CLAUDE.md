# app-launcher

The top-left brand of every app, contributed once as `AppShell.Brand` — apps
never draw their own header (the shell places it; see
[`primitives/app-shell`](../../../primitives/plugins/app-shell/CLAUDE.md)).

- **Launcher** (both forms) — the current app's own mark in an icon button: its
  `Apps.App` entry's `mark` (a drawn logo) when it registers one, else its rail
  `icon`; the equin `<Logo>` (`ui/logo`) outside any app. Each app keeps its
  identity at the top-left; the button is the same launcher everywhere. It is
  wrapped in [`HoverPopover`](../../../primitives/plugins/overlay/plugins/hover-popover/CLAUDE.md).
  Click (link gestures: ⌘/middle-click opens it in a new browser tab) → the
  deployed composition's home app via `useHomeApp()` — declared by the
  composition manifest's `home`, never named here (on main, the app gallery).
  Hover / ArrowDown → every other `Apps.App` entry, in rail order, as the
  `icons` DataView at `density="compact"` (four tiles a row in the `picker`
  popover) — the same view and the same fields as Home's gallery, so the two
  cannot drift. The `installedApp` row kind (`core/`, a
  `rowKind`: a collection with no server) is that schema — the name and the icon
  — presented in `web/` (the icon: leading, drawn through `AppIconAvatar`);
  `appRow(entry)` projects an `Apps.App` contribution into a plain row (keeping
  the entry as `row.entry` for activation) and `appRowOverrides` marks the icon
  leading. Plugins add fields to every list of apps with
  `clientFields(installedApp, …)` (Home's usage stats). It lives here, not in `app-icon`:
  `apps-core` imports `app-icon`, and data-view's own imports reach back to
  `apps-core`, so `app-icon` importing data-view would close a cycle. The current app is the view's
  `selectedRowId` (marked, and where ArrowDown lands); the view owns the arrow
  keys. No toolbar band: a hosted frame draws the head line, the grid, then a footer line with
  "All apps" (= the icon's click) and the hover-revealed options trigger
  (search). Its own view config, `apps-core.launcher`. Its order is the
  rail's: every app DataView passes `useAppManualOrder()` as `manualOrder`, so
  a drag there moves the app in the `Apps.App` layout and every list follows
  (see `apps-core`, "Every app list has one order"). A pick goes through
  `useActivateApp` (tabs), the one activation the rail and Home share — so
  ⌥-clicking a tile opens that app's navigator column BESIDE what is on screen
  (the pages tree, the prototype gallery) instead of switching to it, wherever
  an app is picked. An app opts in by declaring one `opensInPlace` pane
  ([`pane`](../../../primitives/plugins/pane/CLAUDE.md), "Navigator columns");
  nothing here names it.
- **The popover's lines are chrome regions** — the head line
  (`AppLauncherSlots.Head`, above the grid) and the foot line
  (`AppLauncherSlots.Foot`, beside the search) are `defineChromeRegion`s
  (`primitives/action-presentation/chrome-region`), not JSX of the popover: `back`
  ("Back to <app>", `phone: "fan"` — its own entry in the phone's ⋯ menu,
  nearest the button) and `home` ("All apps", `phone: "own-action"` — the
  home app's tile in the Apps grid stands for it on a phone). Each renders
  `null` while it does not apply, read from the tab set it is drawn in; the
  head line is not drawn while none of its actions renders (a CSS `:has`
  on its box), and "All apps" hides while "Back to <app>" already goes to
  the home app. They close the popover through `ChromeDismiss`. On a phone,
  the Apps sheet is headed by both regions' rows (`PhoneRegionRows`) and the
  ⋯ menu carries their entries (`PhoneActions.Action` `launcher`,
  `PhoneRegionEntries`). A new line is a contribution to one of the
  regions, never JSX in the frame — the phone audit's `chrome-parity` pass
  flags a control in a line (`data-chrome-host`) that is no region action's.
- **Back to where you came from** — when the user came from an app made for
  opening others, the head line is "Back to <app>"
  (`internal/return-target.ts`, `components/launcher-lines.tsx`). The way back is a stack, most recent first:
  the top of the focused tab's own way back (`Tab.openedFrom` in
  `apps-core/tabs` — the launcher apps, declared `defineApp({ launcher: true })`
  — Isle, it was opened from: pushed when the tab leaves one, popped when it
  lands back on it), then under it the surface-mode app the surface just left
  (`previousMode` — the Desktop, after a window went full screen; its windows
  are still there). So Desktop → Isle full screen → an app offers "Back to
  Isle", and Isle then offers "Back to Desktop". Picking it is that app's
  `useActivateApp`, as its tile would be. Nothing is named here: a new
  surface-mode app or launcher app gets the line for free.
- **`form="header"`** (sidebar header) — launcher + the current app's name, a
  link to that app's own `basePath` (not the gallery). The name is the row's
  flexible, truncating cell; the launcher is rigid.
- **`form="icon"`** (leading edge of a sidebar-less app's top chrome) — the
  launcher alone.
- **Floating** (`FloatingAppLauncher`, `Apps.Overlay` — inside the tab state, which switching apps needs; `Core.Root` is outside it; the page's layout and every `AppEmbed` mount it) — a surface no app switcher frames would leave an
  app that draws no brand (Home's gallery, the website, Keyboard Party) with
  no way to another app: a mode that draws its own frame (solo, the desktop)
  hides the rail and tab bar, and a contained tab set (an `AppEmbed`) never
  draws them. The desktop gets it too, beside its shelf's launcher, so the
  top-left corner switches apps everywhere; there the brand does not count
  (a mode that paints every tab — `placementShowsUnfocused` — puts the focused
  app's brand in its window, not the corner), and a window whose titlebar
  reaches the corner keeps the launcher's room. Elsewhere, when the focused
  surface draws no brand, the
  launcher floats at the top-left of its box (the viewport, or the embed's)
  on the same anchored band as the floating action bar
  (`floating-bar-band`), hidden until the pointer comes within 96px of that
  box's corner (a window `pointermove` listener measured against a fixed
  zero-size corner marker — an invisible hover zone would swallow clicks on
  the app) and kept shown while focused or while its grid is open. "Draws no brand" is read from what is
  mounted — `useBrandDrawnOn(focusedTabId)` from `primitives/app-shell` —
  never declared per app.

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: The app brand every app shell draws (AppShell.Brand): the launcher — the current app's own mark — click for the composition's home app (the app gallery on main), hover or ArrowDown for a grid of every other installed app (switching exactly as the rail does) — plus, as the sidebar header, the current app's name linking to its own home. Where no app switcher frames the surface — solo (fullscreen), the desktop, or an AppEmbed, which draws no rail or tab bar — a surface that draws no brand (on the desktop, always) gets the launcher floating at the top-left of its box, revealed as the pointer nears that corner. The popover's head line (Back to <app>, when the user came from a launcher app or a surface mode) and foot line (All apps, hidden while Back already goes to the home app) are chrome regions (AppLauncherSlots.Head / Foot). On a phone neither the top-left launcher nor the floating one is drawn: the phone action button's Apps sheet (PhoneActions.Action 'apps') is the app grid there, headed by the regions' rows, and Back to <app> is its own entry in the ⋯ menu, nearest the button.
- Web:
  - Slots:
    - `AppLauncherSlots.Head`
    - `AppLauncherSlots.Foot`
    - `AppLauncherSlots.AppActions`
    - `AppLauncherSlots.ReturnTip`
  - Slot contributors:
    - `AppLauncherSlots.Head` ← `apps-core.app-launcher`
    - `AppLauncherSlots.Foot` ← `apps-core.app-launcher`
    - `AppLauncherSlots.AppActions` ← `apps-core.app-category`
    - `AppLauncherSlots.ReturnTip` ← `apps.desktop.windows`
  - Contributes:
    - `AppShell.Brand` "Brand" → `AppBrand`
    - `AppLauncherSlots.Head` → `BackToApp`
    - `AppLauncherSlots.Foot` → `HomeLine`
    - `PhoneActions.Action` "Entries" → `LauncherFanEntries`
    - `PhoneActions.Action` "Apps" → `AppsSheet`
    - `Apps.Overlay` "Overlay" → `FloatingAppLauncher`
    - `FieldPresentation.Register` "collection:apps.installed-app"
    - `Fields.Identity` "app-icon"
    - `Hints.Hint` "app-launcher.switch-apps"
  - Uses: 64 symbols — full list in [REFERENCE.md](./REFERENCE.md)
    - `apps-core` ×8
    - `apps-core/tabs` ×6
    - `apps-core/phone-actions` ×4
    - `primitives/data-view` ×4
    - `hints` ×3
    - `network/live/live-state` ×3
    - `primitives/action-presentation/chrome-region` ×3
    - `primitives/css/ui-kit` ×3
    - `apps-core/app-icon` ×2
    - `audience/developer-mark` ×2
    - `primitives/app-shell` ×2
    - `primitives/css/fill` ×2
    - `primitives/css/theme-boundary` ×2
    - `primitives/link-gesture` ×2
    - `reorder` ×2
    - `apps-core/chrome-theme.chromeThemeScope`
    - `fields.Fields`
    - `network/live.FieldPresentation`
    - `primitives/action-presentation/action-form.useActionForm`
    - `primitives/action-presentation.PanelActionRow`
    - `primitives/avatar.useAvatarPresentation`
    - `primitives/css/center.Center`
    - `primitives/css/line.Line`
    - `primitives/css/spacing.Stack`
    - `primitives/css/text.Text`
    - `primitives/dom/input-mode.useIsPhone`
    - `primitives/embed.isChromelessDocument`
    - `primitives/overlay/hover-popover.HoverPopover`
    - `primitives/pane.usePaneStore`
    - `ui/icons.Icon`
    - `ui/logo.Logo`
  - Exports (types): `AppRow`
  - Exports (values):
    - `AppIconCell`
    - `AppLauncherSlots`
    - `appRow`
    - `appRowOverrides`
    - `useAppManualOrder`
- Core:
  - Uses:
    - `audience.AUDIENCES`
    - `fields.defineFieldIdentity`
    - `fields.defineFieldType`
    - `fields/json.jsonFieldType`
    - `fields/json/config.jsonField`
    - `fields/text/config.enumTextField`
    - `fields/text/config.textField`
    - `hints.defineHint`
    - `hints.defineHintAnchor`
    - `network/live.rowKind`
    - `ui/icons.symbol`
  - Exports (values):
    - `appIconIdentity`
    - `appLauncherAnchor`
    - `appLauncherHint`
    - `installedApp`
- Cross-plugin:
  - Uses tokens:
    - `ui/tokens/color-palette --background`
    - `ui/tokens/density --chrome-brand-mark-size`
    - `ui/tokens/density --space-xs`
    - `ui/tokens/shadow --shadow-sm`
    - `ui/tokens/shape --radius`
    - `ui/tokens/shape --spacing`
    - `ui/tokens/sidebar-metrics --sidebar-brand-gap`
    - `ui/tokens/sidebar-metrics --sidebar-brand-mark-size`
    - `ui/tokens/sidebar-metrics --sidebar-brand-name-pad-x`
    - `ui/tokens/sidebar-metrics --sidebar-brand-tile-radius`
    - `ui/tokens/sidebar-metrics --sidebar-brand-tile-size`
    - `ui/tokens/sidebar-palette --sidebar-accent-foreground`
    - `ui/tokens/sidebar-palette --sidebar-brand-tile`
    - `ui/tokens/sidebar-palette --sidebar-brand-tile-foreground`
  - Imported by:
    - `apps-core/app-category`
    - `apps/desktop/windows`
    - `apps/home/app-cards`
    - `apps/home/usage-fields`
    - `apps/website/landing/screenshot`
    - `companions/menu-bar/app-grid`
- Exemptions:
  - Exempts itself from: `react-compiler:no-silent-skips` — `web/components/floating-app-launcher.tsx` (debt)

<!-- AUTOGENERATED:END -->
