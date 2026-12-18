# Prototypes

A prototype is a throwaway UI mockup: one flat folder in
`~/.equin/apps/prototypes/<id>/`, with an `index.html`. It is **not in
the repo**: write there directly and commit nothing. That folder is shared by
every worktree and main and shows at `http://equin.localhost:<port>` as
soon as you save. No build is needed. Its pin, Done mark, tag and deletion are not in
the folder: they are per-instance DB state, set in the app.

## Creating one

- `./equin prototype new "Title"` mints the folder from `_template/` and
  prints its id. Never copy the template by hand, and never name the folder:
  other places refer to the prototype by its id, so the id must never change.
  Its name is the `<title>`.
- If your prompt already names a folder, edit that one instead.
- **One prototype per request.** Asked for several directions? Build all of them
  in one prototype, as an option (`direction: dense | airy | split`). The
  reader compares them by flipping one pill in place; separate prototypes
  become near-duplicate cards, each with its own history.
- Write the id (`proto-…`) in your messages: it renders as a chip that opens
  the prototype. To point at one variant, follow the id with its picks, as the
  document URL's query: `proto-…?pane=floating&accent=#10b981`. That chip
  opens the prototype on exactly that variant, and leaves the user's own
  picks as they are. To point at one state, follow it with a declared scene:
  `proto-…#bcc-warning` or `proto-…?pane=floating#bcc-warning` (§ Scenes).
  Never write a raw fragment (`proto-…#m=q6&reply=all`): it is not a link.

## History

Every agent turn that changes the folder is saved as a version, with the
request that caused it. Before changing a prototype that already has versions,
read how it got there:

```bash
./equin prototype log <id> -p      # versions, requests, diffs
./equin prototype restore <id> v3
./equin prototype checkpoint <id> -m "…"   # only for edits outside an agent turn
```

The history is a bare git repo per prototype,
`~/.equin/apps/prototypes/_history/<id>.git`; plain `git --git-dir …` may
**read** it (`log -S`, `show <sha>:index.html`). Never write to `_history/`, and
never create a `.git` inside a prototype folder.

## Rules

- **Design from a blank page.** Don't open other prototypes' folders or
  `plugins/` for inspiration. Prototypes exist to explore new ideas; starting
  from an existing answer defeats that.
- **Free CSS, never the app's components or theme.** A mock built from what
  the components already draw can look no better than the app does today. The
  mock leads the design; the app rises to it, not the other way round.
- **Flat folder.** The server serves `<id>/<file>` only, so no subdirectories.
  Reference files relatively.
- **It must render opened off disk (`file://`).** So JSX goes inline in
  `index.html`: Babel can't fetch an external `src` there. CDN scripts, `.js`,
  `.css` and images are fine.
- **Fluid layout.** Use `max-width` and padding, and let grids stack. Never use
  a fixed `width: 1280px`. Compare shows the mock at several widths next to
  the real app, which reflows; a fixed-width mock gets cropped.
- **Filling one screen:** use `var(--prototype-screen-height, 100vh)` (in JS,
  read that property, falling back to `innerHeight`). With Whole page on, `100vh`
  is the whole page height — and a page sized in `vh` or from `innerHeight`
  follows its window, so it has no whole-page height at all.
- **It runs as untrusted content, off the app.** The app frames a prototype on
  its own origin (`http://<id>.content.localhost:<port>/<ns>/…`): its own files,
  `localStorage` and nested frames of its own pages work; the app's API,
  `window.top` and a Service Worker do not. Never reach for the app from a
  mock.
- Make the smallest thing that shows the idea: a button, a card or a full app.
  React is optional.
- **Implementing one in the app** follows § Matching an app to its prototype
  below.
- Avoid instructions written in the UI. A well-designed UI is intuitive and
  explains itself, so the page carries no plain-text "how to use this" copy.
  If more info is really needed, put it in a tooltip or surface it only when
  the user actually needs it.

## Matching an app to its prototype

Any task that brings an app to a `proto-…` follows this path, however it is
worded ("theme X like the mock", "update X to match", "make it look like…").
A theme is one way to close a difference, never the whole job.

1. **Pixel-perfect, animations included**, unless the context shows the
   mockup was only about structure (a flow, a layout). The app rises to the
   mock; **the mock's look is never edited**, to match the app or to get a
   tool past it (declaring a view as a scene, § Scenes, is not a look
   change). Only the user decides the mock is wrong.
2. **A theme measured off the mock** in every token group the mock decides
   (type roles, density, shape, data-view chrome, sidebar, chart, …), not
   just colour and font ([`theme` skill](../.claude/skills/theme/SKILL.md);
   the Prototypes app's theme, `apps/prototypes/shell`, is the precedent).
3. **Find the setting that exists before calling a value out of reach.**
   Each `✗` row of step 5 names what sets the app's value: `→ token --x
   (group "g", file)` is a theme setting; `…, but set here by the app's own
   CSS` is a hand override to remove; `computed from`, `no token` or `no
   <prop> declared` is one the theme does not reach yet — unless the drawing
   component takes it from its caller (a prop, an entry field). Read the
   named group's CLAUDE.md, or look across
   [`ui/tokens`](../plugins/ui/plugins/tokens/CLAUDE.md). Often missed:
   - **Brand**: the glyph is the `Apps.App` entry's `mark`
     ([`app-launcher`](../plugins/apps-core/plugins/app-launcher/CLAUDE.md));
     the tile around it and the name: `sidebarBrandTile*`,
     `sidebarBrandMarkSize`, `sidebarBrandName*`
     ([`sidebar-metrics`](../plugins/ui/plugins/tokens/plugins/sidebar-metrics/CLAUDE.md),
     [`sidebar-palette`](../plugins/ui/plugins/tokens/plugins/sidebar-palette/CLAUDE.md)).
   - **Sidebar**: nav rows `radiusNavRow` (shape), `sidebarRowPadY`, the
     current row `sidebarActive` / `sidebarActiveEmphasis`; section heads
     `sidebarHeading*` (sidebar-metrics, -palette); tree rows `treeRowPadEnd`, `treeRowForeground`,
     `treeIconSize` ([`tree`](../plugins/primitives/plugins/tree/CLAUDE.md)).
     A count is data the row draws (`count`, tone `attention` for an inbox's
     pill), styled by `sidebarCount*` / `sidebarCountAttention*`
     ([`nav-count`](../plugins/primitives/plugins/app-shell/plugins/nav-count/CLAUDE.md)).
   - **Pane title**: density `chromePaneTitleRole` / `…Emphasis` /
     `…Family`, color-palette `paneTitleForeground`
     ([`density`](../plugins/ui/plugins/tokens/plugins/density/CLAUDE.md),
     [`color-palette`](../plugins/ui/plugins/tokens/plugins/color-palette/CLAUDE.md)).
   - **Type**: `*Headline` for page titles, `lineHeightBase`, the heading
     roles' `fontWeight*` and `letterSpacing*`, `letterSpacingEyebrow`,
     `fontWeightControlFilled`
     ([`type-scale`](../plugins/ui/plugins/tokens/plugins/type-scale/CLAUDE.md));
     a bold label is `<Text strong>`, never a weight class
     ([`text`](../plugins/primitives/plugins/css/plugins/text/CLAUDE.md)).
   - **Lists**: `listTitle`, `listSlotGap`, a ruled toolbar
     `toolbarRule*` / `toolbarPad*`, the search box `search*` (its
     `searchBorder` is `transparent` by default), group headers
     `groupHeaderPadTop` / `…Bottom` (a tag's dot is the tag's own colour)
     ([`data-view` tokens](../plugins/ui/plugins/tokens/plugins/data-view/CLAUDE.md));
     rows `padRowX/Y`, `rowGap`, `coverThumbW/H` (density; a sub-theme when
     only one list is dense), a dense media row adds `stackedTrailing:
     "slots"` ([list § One or two lines](../plugins/primitives/plugins/data-view/plugins/list/CLAUDE.md#one-or-two-lines-optionslines)).
   - **Dates**: "Oct 2025" is the field's `display: "month-year"` (its
     `FieldPresentation.Register` or `fieldOverrides`), never a hand `cell`;
     each type's cell lists the displays it draws
     ([`date/table`](../plugins/fields/plugins/date/plugins/table/CLAUDE.md)).
   - **Cards**: a framed box is `Part.Card`, never a hand border and
     padding; `wash` for its fill, `inset="compact"` (`partCardCompact*`)
     for a denser one beside roomy ones, never a sub-theme
     ([`surface-parts`](../plugins/primitives/plugins/css/plugins/surface-parts/CLAUDE.md)).
   - **On/off**: a picked chip (a filter, a tag) is `<ToggleChip active>`
     in its variant (`solid`, `ghost`, `tinted`, `outline`)
     ([`toggle-chip`](../plugins/primitives/plugins/css/plugins/toggle-chip/CLAUDE.md));
     an on/off button is `<Button pressed>` / `<IconButton pressed>`, never
     `aria-pressed`; its look color-palette `pressed` / `pressedForeground` /
     `pressedBorder`
     ([`ui-kit`](../plugins/primitives/plugins/css/plugins/ui-kit/CLAUDE.md#a-toggle-button-is-pressed-never-aria-pressed)).
   - **Elsewhere**: [pill buttons](../plugins/ui/plugins/tokens/plugins/shape/CLAUDE.md#pill-buttons);
     the [chart](../plugins/ui/plugins/tokens/plugins/chart/CLAUDE.md)
     palette (`chart-1` is every one-series chart's colour, never the
     accent); an app bottom bar's fill color-palette `bottomBar`, density
     `bottomBarPadX/Y` and `bottomBarRuleTop` / `…Bottom` (ruled off the
     content above: `1px` / `0px`)
     ([`bottomBarSlot`](../plugins/primitives/plugins/app-shell/CLAUDE.md#a-bar-for-the-whole-app-bottombarslot)).
4. **Shared parts before app CSS.** Cards, galleries, strips, hover controls,
   tinted boxes: surface-parts' [§ Shared content
   first](../plugins/primitives/plugins/css/plugins/surface-parts/CLAUDE.md#shared-content-first);
   an app-wide bar (a player, a transport) is app-shell's
   [`bottomBarSlot`](../plugins/primitives/plugins/app-shell/CLAUDE.md#a-bar-for-the-whole-app-bottombarslot).
   A local-part exemption is the last resort for a part only this app draws,
   never for a look a shared part lacks (step 7); its `tried` names the parts
   weighed ([`exempt`](../plugins/framework/plugins/tooling/plugins/exempt/CLAUDE.md)).
   A hand-built grid, sideways scroller or hover reveal is refused
   ([`css` § Hand-built shapes](../plugins/primitives/plugins/css/CLAUDE.md#hand-built-shapes-outside-class-names)).
5. **Measure every view, in each scheme the mock draws.** Every view of the
   mock is a declared scene (§ Scenes). Run this **without `--scene`**,
   once per `--color-scheme light|dark` the mock draws, until it passes (the
   pixel diff alone is drowned by content differences). A mock option drawing
   the scheme (`theme: dark | light`) is set from `--color-scheme` — don't pick
   it in `--options` too:

   ```bash
   ./equin run plugins/apps/plugins/prototypes/plugins/compare/e2e/compare-diff.ts \
     --name proto-… --metrics <app>/e2e/<proto>.parts.json --fail-on-metrics \
     --color-scheme light --out "$EQUIN_SCRATCH/<proto>-light"
   ```
   Every part the run names unmapped is a value left off the mock, not out
   of scope: map it, or declare it `leftOff` with its task (step 7).
   What it measures and fails on:
   [`compare`](../plugins/apps/plugins/prototypes/plugins/compare/CLAUDE.md)
   (states, `skipScenes`, Part metrics, coverage, `appOnly`). Hover states it
   only lists: check those by hover entries.
6. **Register before/after, mock → app, per view** (and per scheme):
   `register_before_after` with `beforePath` = compare-diff's
   `<out>[-<state>]-mock.png`, `afterPath` = `<out>[-<state>]-app.png`, labels
   `mock` / `app`; plus main → this build (`route`, `colorScheme`) for each
   screen changed. Cite every `ba-…` id.
7. **What the parts and settings can't draw is filed, never faked.**
   - A mock value no token, part or setting reaches (steps 3–4): `add_task`
     to the UI Design background supervisor (`background_supervisor:
     "srole-1796404424-6pdu1o"`, `start: "manual"`), naming the component,
     the missing setting and the mock's measured value. No hand CSS, inline
     style or app-local override stands in for it.
   - A compare tool failure (a crash, a value it misreads, a mock it can't
     drive): `add_task` to the Harness background supervisor
     (`background_supervisor: "srole-1794590912-980ltp"`, `start:
     "manual"`). Never route around it by editing the mock.
   - Your report lists every value this run leaves off the mock (part,
     property, mock vs app) with the task filed for it; another task, open
     or done, never covers them. An unmapped part is left off whole: map it,
     or declare it in the mapping's `leftOff` with its task. The run's
     closing block lists every unmapped part, `leftOff` part and token group
     left at its defaults; your report covers each line.

## Metadata (in `<head>`)

```html
<title>Name</title>                          <!-- the only human name; required -->
<meta name="description" content="…" />      <!-- gallery card blurb -->
<meta name="prototype-viewport" content="phone" />
<meta name="mocks" content="exhibit:task-draft/composer" />
```

- `prototype-viewport`: **leave it out** (the page then fills the canvas)
  unless the design is for one kind of screen. A fluid page already shows at
  desktop size on a desktop, and the reader can pick a device. The value is a
  name: `phone`, `phone-landscape`, `tablet`, `laptop`, `desktop`, `wide` or `window`. Not pixels.
- `mocks`: what real app thing this is a mockup of, so the canvas shows it
  alongside. `exhibit:<id>` is one component, `route:/path` one screen,
  `app:/path` the whole app with its chrome. Declare it by default whenever
  the prototype redesigns something that already exists in the app.

## Options

Variants the reader flips between are **declared**, and the app draws the
picker outside the page. Never build a switcher, toggle bar or color input into
the page: the app's picker takes no canvas space and stays out of screenshots
and thumbnails.

```html
<html data-pane="flush" style="--accent: #7c5cff">
<meta name="prototype-option" content="pane: flush | floating | soft-tray" />
<meta name="prototype-option-group" content="Colors" />
<meta name="prototype-option" content="accent: color violet=#7c5cff | azure=#3b82f6" />
```

- **Choice:** name and values are lowercase tokens (`v` is a reserved name).
  The default is `data-<name>` on `<html>`. Style it with
  `:root[data-pane="floating"]`. A pick reloads the frame, so read it once.
- **Color:** use `color` plus suggested values, never a palette enum (an
  enum limits the reader to your guesses; a color option lets them pick any
  color). The
  default is `--<name>` in `<html style>`. Always read it through
  `var(--accent)` or `getComputedStyle` when you need it: a pick repaints live,
  without a reload, so a value copied at load goes stale.
- **Group:** a `prototype-option-group` line starts a group that runs to the
  next one. A prefix matching the group name is dropped on screen
  (`sidebar-width` under "Sidebar" reads "Width").
- An invalid line is left out of the picker and reported on the card.

`./equin prototype options <id>` prints the variant the user is looking
at (one shared pick for every tab and deploy) and its URL — on the prototype's
own content host (`http://<id>.content.localhost:<port>/<ns>/api/prototypes/<id>/…`).
`<ns>` is this checkout's deploy when it has one, else main's: prototypes are
host-global and need no build, so `options`, `list` and `new` work from any checkout.
To render a variant, change that URL's query (`?pane=floating&accent=%2310b981`)
and load it, e.g. with `e2e-harness/e2e/screenshot.ts --url …`. Never load
`/api/prototypes/…` on an app origin: it serves untrusted content, so it
answers 403 `content-only` there. **Never change the user's picks**:
clicking the picker in a browser script changes them for everyone.

## Scenes

A **scene** is a named state of the design — which screen, message, composer
or popover is open — so a link, a frame or a screenshot can open it directly.
An option is a design alternative to compare; a scene is a place in one
design. States worth comparing side by side stay options.

```html
<meta name="prototype-scene" content="#m=q6&reply=all&bcc=1"
      data-name="bcc-warning" data-title="Reply all, Bcc row open" />
```

- `content` is the URL fragment that opens it, **with** its `#`. Its grammar is
  yours (`#k=v&…`, `#/page`, …): the page reads `location.hash` **once at
  load** and builds that state. Opening another scene reloads the frame.
- `data-name` is the stable name (lowercase, digits, dashes) links use:
  `proto-…#bcc-warning`. `data-title` is an optional label.
- **Group:** past a handful of scenes, group them — a
  `<meta name="prototype-scene-group" content="Reply" />` line starts a group
  that runs to the next one; the Scene menu shows each group as a submenu.
- **Every view is a scene.** A mock that draws several views or panels (a
  sidebar's Inbox and Explore, a detail page, an open queue) declares each as
  a scene: what the page holds only in its own state no link and no
  comparison can open. compare-diff explores the mock one click deep from
  its start and fails on a state a click reaches that draws what no scene
  draws — a safety net for a forgotten view, not a substitute for declaring
  each.
- A scene spells out **every** key it depends on, so a value remembered in
  `localStorage` from an earlier session cannot leak into it.
- A fragment the page cannot restore (an unknown mock id) must render a
  **visible error**, never quietly fall back to the default screen.
- Navigating may rewrite the hash; the scene is only where the frame opens.
- The canvas draws a Scene pill per frame; `./equin prototype options <id>`
  lists every scene with its link and document URL (screenshot it with
  `screenshot.ts --url`). An invalid tag is reported on the card.
