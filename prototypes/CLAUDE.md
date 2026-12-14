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
- **Implementing one in the app means pixel-perfect**, animations included,
  unless the context shows the mockup was only about structure (a flow, a layout).
  - The app wears a **theme measured off the mock** in every token group the
    mock decides (type roles, density, data-view chrome, …), not just colour and
    font — the Prototypes app's theme (`apps/prototypes/shell`) is the precedent.
  - A difference in **shared chrome** (DataView toolbar, chips, menus, controls)
    is a token to set — or to add to its group — never a waiver: "it's the
    shared component" is not a reason to differ.
  - **The app moves, never the mock.** Close a difference with a theme token
    or a variant of the shared primitive, not by changing the mock to fit what
    a component draws — unless the user decides the mock is wrong.
  - Verify with `compare-diff.ts --metrics <app>/e2e/<proto>.parts.json` (the
    compare plugin's "Part metrics"): the pixel diff is drowned when the
    mock's content differs from the app's, so weight, colour, width and a
    missing divider only show as measured values. Run it with
    `--fail-on-metrics` and **without `--scene`** — it then opens every
    declared state of the mock (the start and each scene, the app moved to
    each by the mapping's `appSetup`) and explores the mock for states a click
    reaches that no scene declares — and keep going until it passes: it fails
    on a declared state not measured, on a state the mock reaches undeclared,
    on any value off **and** on any
    visible element kind, mock or app, the mapping does not read (its
    "coverage" block lists them) — only the sample content the mapping names
    in `sampleContent` is left out, and what the app draws that the mock
    does not is declared in `appOnly` with a note (printed as a difference). Each mapped part also compares its drawn
    children (offsets, gaps, icon size, glyph and style). Hover states it only
    lists: check those by hover entries.
- Avoid instructions written in the UI. A well-designed UI is intuitive and
  explains itself, so the page carries no plain-text "how to use this" copy.
  If more info is really needed, put it in a tooltip or surface it only when
  the user actually needs it.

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
