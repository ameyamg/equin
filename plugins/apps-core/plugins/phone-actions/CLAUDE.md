# phone-actions

The phone action button: on a phone (`useIsPhone()` from `primitives/dom/input-mode`, below 768px) the one
thumb-reachable way to switch apps and file a wish. Spec: prototype
`proto-1794375712-lso8wv` (switcher `fab`, fab-menu `stack`, fab-icon `dots`).

- **Mounted at `Apps.Overlay`** (inside the tab state, which switching apps
  needs) — by the page's layout and by every `AppEmbed` — and drawn by ONE of
  them: each tab set mounting it claims the button on a phone, and the
  outermost claim draws it (`internal/owner.ts`: fewest enclosing tab sets,
  `useTabs().depth`, then the earliest claim). So an embed inside a page that
  draws the button draws none, an embed on a page that mounts no `Apps.Overlay`
  (the website's `/about/demo` on its own composition) draws it, and two
  never show at once. Never in a chromeless document (a companion panel).
  Desktop draws nothing.
- **Its look** is `phoneActionsTheme` (`internal/theme.ts`): a fixed theme
  extending the chrome's graphite (`extendFixedTheme`) with the mock's
  periwinkle `primary` and dark glyph, and its 60% black `scrim` behind the
  open menu and the sheets — a fixed theme, so the sheets (popups) keep it.
- **The sub-actions are `PhoneActions.Action`** — `{ id, label, icon,
  component }` (or live entries, below), a render slot ordered by
  `config/apps-core/phone-actions/action.jsonc`. The button names no
  contributor: `apps-core/app-launcher` contributes Apps (the app grid),
  `wish` contributes Wish (`WishField`). The host owns the chrome around each
  — the bubble, the bottom sheet (ui-kit's shared `BottomSheet`: grabber, drag to dismiss, scrim, slide) — and the
  contribution's `component` is only the sheet's body, handed `close`.
- **Place** — dragged anywhere (a press moving 6px is a drag, else a tap),
  it snaps to the nearer side edge; `{ side, top }` is kept in a page-wide
  web-storage store, and the top is clamped to the viewport on every render,
  so a resize never loses it.
- **Menu** — a tap fans the bubbles toward the open side (down from the top
  half, up from the bottom half), labelled on the inner side; ⋯ turns into ×.
- **Tuck** — any scrolling gesture on the page (touchmove or wheel, never a
  pane scrolling itself) tucks it into a
  10px edge tab, back 900ms after the last scroll or on a tap. Hidden while
  one of its sheets is open, and while the on-screen keyboard is up
  (`useKeyboardInset`). A sheet sits on the keyboard's top edge and pads
  clear of the home bar (`viewport-insets`). It is one `ViewportOverlay` (the popover layer,
  click-through but on what it draws), mounted with the page: a sheet or
  drawer portaled later paints over it (the sidebar drawer covers it).

## The phone frame (P10)

Design: P9 of `research/2026-11-30-global-phone-primitives-fable.md` (B10) /
P10 of the Opus variant (T10). The ⋯ is the phone's one piece of chrome:
nothing sits in the top-right corner over an app's header.

- **The action bar is its More sheet.** `shell/global-action-bar` draws
  neither host on a phone; it contributes a `PhoneActions.Action` ("More")
  whose sheet lists the `ActionBar.Item`s (`PhoneRegionRows`), headed by the
  health report's button, and a
  `PhoneActions.Badge` — the health dot (with the bar's background work as
  its ring) at the ⋯'s corner, drawn only while it has something to say.
  An item that is already a phone action of its own says so
  (`ActionBar.Item` `phone: "own-action"`: Wish); one under way is promoted
  (`phone: { promoted }`: music while it plays) — joining the menu at once
  and leaving only while it is open or as it next opens, More keeping a row it
  opened with until it closes, so nothing it opened is torn down by the move.
- **An embed's own Apps beside the page's** — an action marked `perTabSet`
  (Apps: it switches the apps of the tab set it is drawn in) is also offered
  by an embedded tab set that does not draw the button (the demo under
  equin's own frame on main's `/about/demo`): the embed publishes it on the
  drawing button (`internal/owner.ts`'s offers), labelled with the embed's
  `AppEmbed` `label` — "Demo Apps" right after "Apps" — and draws its sheet
  in its own tree, so the grid lists and switches the embed's apps. The
  drawing button steps away while such a sheet is open. Offered only while
  the embed's box has a size (a keep-alive tab behind another has none). A
  `perTabSet` action has no outside `open` (tsc refuses it): one outside
  opener cannot pick among tab sets. Where the embed draws the button itself
  (the standalone website's demo), its Apps is the one Apps.
- **One ordered menu** — `PhoneActions.Action` holds both kinds of menu
  item, in its jsonc's order, nearest the ⋯ first: a bubble opening its sheet
  (`{ id, label, icon, component }`), or **live entries** (`{ id, kind:
  "entries", component }`): a component rendering the entries it offers right
  now, each a `PhoneMenuEntry` (the thing itself on the menu's card; a tap
  closes the menu; a card holding no control is not drawn, and a step
  offering none takes no room). So an entry can sit nearest the thumb ("←
  Back to Isle") or after the bubbles (Reload, music). The fan is one column
  from the button toward the open side; each step flies out of the button.
  Entries are mounted while the menu is closed too (inert), so a popover an
  entry opened outlives the menu.
- **Chrome regions** — a piece of desktop chrome is a chrome region
  (`defineChromeRegion`, `primitives/action-presentation/chrome-region`): a render slot of
  `ChromeAction`s, each saying at most where a phone puts it (`phone`:
  omitted, a row of its region's sheet; `"fan"`, its own ⋯ entry; `{
  promoted }`, an entry while under way; `"own-action"`, the ⋯ has it
  already). The button names no region: a region's OWNER draws its phone
  home with this plugin's two renderers —
  `PhoneRegionRows({ region, close })` in the sheet it opens from the ⋯
  (every action as a full-width labelled row, `RowsOnlyItem` refusing one
  without a row form; audience-gated, the developer mark after the label;
  less the ones placed elsewhere, and a promoted one promoted as the sheet
  opened), and `PhoneRegionEntries({ region, everyAction? })` as a `kind:
  "entries"` item ("fan" ones, promoted ones while promoted; `everyAction`:
  the menu IS the region's home). Each hands its actions a `ChromeDismiss`
  (the sheet's / the menu's close). The regions today: `ActionBar.Item`
  (More, and its promoted music entry), `ActionBar.Glance` (the collapsed
  bar's chips, Reload: every one an entry), `AppLauncherSlots.Head` (Back to
  <app>, an entry nearest the ⋯) and `.Foot` (All apps — `own-action`: the
  home app's tile in the Apps grid stands for it). The phone audit's
  `chrome-parity` pass (`debug/phone-audit`) fails a desktop chrome action
  with no phone counterpart.
- **One tab on a phone** — a phone draws no tab bar and no rail (neither has
  a phone path: the surface is the focused tab alone), so the tab bar's
  actions have nothing to carry over and no Tabs sheet exists: switching
  apps (Apps) swaps the one tab's app.
- **App-scoped actions** — `PhoneActions.Action` `app` (an `AppRef`): offered
  only while that app is the focused one of the tab set drawing the button
  (Keyboard Party's Party settings).
- **Hold-to-open / hidden** — `Apps.App` `phoneButton: "held" | "hidden"`,
  read from the focused app's entry. `held`: a tap only says "Hold to open";
  a 2 s press (a ring fills round the button) opens the menu; a key press
  does not open it either; a drag still moves it. `hidden`: not drawn (an
  immersive surface with its own way out). A declaration on the app, not a
  hook a mounted component calls: a keep-alive tab of the app behind another
  must not change the button.
- **Hint anchors** — `PhoneActions.Action` `anchors`: the anchors of the
  desktop control the action stands in for, registered on the ⋯ while the
  action is offered (`AnchorOn`). The launcher's "Switch apps" tip and the
  Home tour's toolbar step land on the ⋯ (`appLauncherAnchor` on Apps,
  `actionBarAnchor` on More, `wishButtonAnchor` on Wish). The tip's own copy
  there is `hint.phone` (hints). The launcher's tip is asked for on a
  phone by app-launcher's `Apps.Overlay` (the brand's launcher is not drawn
  there, or sits in a closed drawer). A `held` button carries no anchors: a
  tip teaching a tap on it would be wrong.
- **Toasts clear it** — resting in the bottom half, the ⋯ reserves the
  screen's bottom up to its top edge (`viewport-insets`' `useReserveBottom`),
  and the toast stack sits above the largest reservation. Docked, it
  reserves up to the tab bar's top.
- **It clears a bottom sheet** — a surface standing on the bottom edge (a
  `DetentSheet` at rest, a non-modal `BottomSheet`: `viewport-insets`'
  `surface` reservations) lifts the ⋯ to 12px above it, so it never covers
  the sheet's first row; it follows the sheet as it settles and goes back
  down with it (the stored place is untouched). With no room left above
  (a sheet at full) it would cover the sheet's own controls (a composer's
  Send, a footer), so it rests as its edge tab at its own place
  (`restingPoint`'s `covering`), reserving nothing for the toasts; a tap on
  the tab opens the menu (the tab is the button there, not a way back), a
  drag moves it, and it comes back whole as the sheet lowers.
- **Opened from elsewhere** — `PhoneActions.Action` `open` (`{ subscribe,
  isOpen, setOpen, present }`): the sheet's open state lives outside the
  button, so code that opens the thing the action stands for opens its sheet
  (Wish's store: `openWish` / `insertIntoWishDraft`, the Home tour's Try it).
  Such an open replaces the sheet the user had picked. The button `present`s
  each such action while it would draw its sheet — not while it is hidden or
  has no actions, and on a `held` button only the one the user held it and
  picked — and the owner refuses an outside open nothing presents and closes
  when the last presenter goes. So an open can never wait unseen and pop up
  later in another app.
- **The anchors sit on the ⋯ only while it is shown** (not away — a sheet
  open, the keyboard up).
- **`PhoneTabBar`** — an app's optional bottom tab bar on a phone
  (`{ id, label, icon, active, onSelect }[]`), rendered by the app as the
  last block of its layout's column, in flow (`KeyboardDock`), hidden while
  the keyboard is up, nothing on a wider window. Its last cell is an empty
  slot the ⋯ docks into (`internal/dock.ts`, a page-wide store of the slots
  on screen, newest wins; a bar with no box — its tab kept alive behind
  another — or laid out past the viewport's edge withdraws): docked, the
  button sits in the slot, does not drag or tuck, and fans its menu upward.
  A bar in an embedded tab set (`useTabs().contained`: an AppEmbed, the
  website's demo) scrolls with its page, so it keeps no slot. An app without
  one keeps the floating ⋯. No app renders one yet (the Agent manager's tab
  bar is its design's option D3-A, not decided).

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: The phone action button: on a phone (below 768px), a floating button the thumb can reach — dragged anywhere, snapping to the nearer side edge, its place remembered and kept on screen as the window resizes. A tap fans its menu (PhoneActions.Action, one ordered list: Back to <app>, Apps, Wish, More — the action bar — the focused app's own, Reload, music playing) out toward the open side: a labelled bubble opening its sheet, or live entries drawn as themselves while offered, its ⋯ turning into ×; each opens its sheet from the bottom, the button hidden while one is open. PhoneActions.Badge marks sit at its corner (the health report's dot), an action's hint anchors (the launcher's, the action bar's) point at it, and it reserves the screen's bottom it covers so the toasts stack above it. The focused app may make it hold-to-open (a two-second press, its ring filling) or hide it (Apps.App phoneButton). PhoneTabBar: an app's optional bottom tab bar on a phone, the ⋯ docking into its last cell. While the page scrolls it tucks into a thin edge tab, back about a second after scrolling stops (or on a tap). Desktop chrome is unchanged. PhoneRegionRows / PhoneRegionEntries draw any chrome region (defineChromeRegion) on a phone — as a sheet's rows, or as entries in the menu — so a region's owner draws its phone home in one line and its actions write no phone code.
- Web:
  - Slots:
    - `PhoneActions.Action`
    - `PhoneActions.Badge`
  - Slot contributors:
    - `PhoneActions.Action` ← `apps-core.app-launcher`
    - `PhoneActions.Action` ← `apps.keyboard-party.shell`
    - `PhoneActions.Action` ← `shell.global-action-bar`
    - `PhoneActions.Action` ← `wish`
    - `PhoneActions.Badge` ← `shell.global-action-bar`
  - Contributes:
    - `Apps.Overlay` "Overlay" → `PhoneActionButton`
    - `ThemeEngine.FixedTheme` "Phone action button"
  - Uses: 40 symbols — full list in [REFERENCE.md](./REFERENCE.md)
    - `primitives/dom/viewport-insets` ×4
    - `primitives/slot-render` ×4
    - `primitives/action-presentation/chrome-region` ×3
    - `apps-core` ×2
    - `primitives/css/coords` ×2
    - `primitives/css/spacing` ×2
    - `primitives/css/ui-kit` ×2
    - `primitives/dom/element-size` ×2
    - `apps-core/chrome-theme.chromeTheme`
    - `apps-core/tabs.useTabs`
    - `audience/developer-mark.ForAudience`
    - `hints.useHintAnchor`
    - `network/live/live-state.foldResource`
    - `primitives/action-presentation/action-form.RowsOnlyItem`
    - `primitives/css/center.Center`
    - `primitives/css/fill.fillClasses`
    - `primitives/css/layer.layerClasses`
    - `primitives/css/rigid.rigidClass`
    - `primitives/css/text.Text`
    - `primitives/css/theme-boundary.Theme`
    - `primitives/css/viewport-overlay.ViewportOverlay`
    - `primitives/dom/input-mode.useIsPhone`
    - `primitives/dom/web-storage.defineStore`
    - `primitives/embed.isChromelessDocument`
    - `primitives/kept-state.KeepScope`
    - `ui/icons.Icon`
    - `ui/theme-engine.ThemeEngine`
  - Exports (types):
    - `PhoneActionContribution`
    - `PhoneActionOpenState`
    - `PhoneActionSheetProps`
    - `PhoneBadgeContribution`
    - `PhoneEntriesContribution`
    - `PhoneFanContribution`
    - `PhoneTab`
  - Exports (values):
    - `PhoneActions`
    - `PhoneMenuEntry`
    - `PhoneRegionEntries`
    - `PhoneRegionRows`
    - `PhoneTabBar`
    - `usePhoneMenuOpen`
- Cross-plugin:
  - Uses tokens:
    - `ui/tokens/color-palette --background`
    - `ui/tokens/color-palette --border`
    - `ui/tokens/color-palette --foreground`
    - `ui/tokens/color-palette --muted-foreground`
    - `ui/tokens/color-palette --popover`
    - `ui/tokens/color-palette --popover-foreground`
    - `ui/tokens/color-palette --primary`
    - `ui/tokens/color-palette --primary-foreground`
    - `ui/tokens/color-palette --scrim`
    - `ui/tokens/shape --radius`
    - `ui/tokens/shape --spacing`
  - Imported by:
    - `apps-core/app-launcher`
    - `apps/keyboard-party/shell`
    - `shell/global-action-bar`
    - `wish`

<!-- AUTOGENERATED:END -->
