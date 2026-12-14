# Launcher pick on the desktop opens the app solo

## Context

On the desktop (`/desktop`), the floating top-left app launcher swaps the
focused window's app, or opens a new window when none is focused. Everywhere
else the same launcher replaces what is on screen. The user wants a pick there
to open the app **solo** (full screen), the way the other apps' launchers do.

Cause: `useActivateApp` (`apps-core/plugins/tabs/web/internal/use-activate-app.ts`)
is one rule for every mode: "swap the app in the tab the switcher is drawn in,
else the focused tab". On the desktop a tab is a window, and the floating
launcher sits outside every window, so the rule lands on "focused window /
new window". No mode can say what a switcher's pick means there.

## Design

A mode declares where an app switcher's pick opens: a new `PlacementDef`
capability, read generically, so `apps-core` never names the desktop.

1. **`PlacementDef.switcherPickOpensIn?: string`** (`apps-core/plugins/surface/web/slots.ts`):
   "an app switcher drawn outside every tab (the floating launcher, the rail,
   the phone Apps sheet) opens its pick in a new tab under this mode instead of
   swapping the focused one". Derived into
   **`PlacementCapabilities.switcherPickMode: Map<string, string>`**
   (`tabs/web/internal/placement-registry.ts`) in `surface-body.tsx`, and an
   empty map in the two other registrants (`tab-surface/app-tabs-body.tsx`,
   `layout/apps-layout.tsx`). A predicate `placementSwitcherPickMode(caps, id)`
   beside the others. The target mode must be a registered id (else it is
   ignored, like `floating-placement`'s `canGoSolo` check).
2. **Desktop** (`apps/plugins/desktop/plugins/windows/web/floating-placement.tsx`,
   `floatingDef`): `switcherPickOpensIn: "solo"`. The same mode id it already
   names for a window's full-screen button.
3. **`useActivateApp`**: for a tab app, when the switcher has no own tab
   (`ownTabId === undefined`, so chrome outside every window), there is no embed
   boundary, and the current mode declares a pick mode that is registered:
   `openTab(entry.id)` then `setMode(target)`. The capability is read at click
   time (`usePlacementRegistry().peek()` — a render-time subscription there
   would leave the hook uncompiled by the React Compiler). That is the same sequence as a
   window's "go solo" (focus, then `setMode("solo")`). Exiting solo returns to the
   desktop (`previousMode`), where the app is a window. The launcher's existing
   "Back to Desktop" line and the return tip already cover the way back.
   A switcher drawn inside a window (its own brand, a Home window) keeps
   swapping that window in place. ⌥-click (beside) is unchanged.
4. **The launcher's own click and "All apps"** (`app-launcher.tsx`,
   `launcher-lines.tsx` `HomeLine`) go through `activate(gallery)` instead of
   `appLinkProps(gallery.app.basePath)`, so clicking the launcher on the
   desktop also opens Home solo, by the same rule. Same href, so
   ⌘/middle-click still opens a browser tab.

The desktop's shelf and ⌘K keep calling `openTab` (windows): they are the
desktop's own way to open windows.

## Verification

- New vitest in `tabs/web/__tests__/` (pattern of `empty-surface-open.test.tsx`):
  install capabilities with `switcherPickMode {desk → solo}`, mode `desk`.
  A pick from outside any tab opens a new focused tab and the mode becomes
  `solo` (previousMode `desk`). Inside a tab (surface-id set), it swaps in place.
  In a mode without the capability, it swaps the focused tab as before.
- `./equin test` on `apps-core/plugins/tabs`, `app-launcher`, `surface`; `./equin build`.
- On the worktree build: `/desktop`, pick an app from the floating launcher,
  which should open solo. Exiting goes back to the desktop with the app as a window.
  The launcher click opens Home solo. The shelf still opens windows.
