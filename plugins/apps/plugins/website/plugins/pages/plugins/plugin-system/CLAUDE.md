# plugin-system

The plugin system page at `/about/plugin-system` — how equin is put together,
as one scroll-driven isometric zoom out over a city of glass bricks. Ported
from the prototype `proto-1794379870-rcqzur`, which stays the design reference,
at the options picked on it: `block: #63a5f8`, `swap: #fb923c`,
`pick: #fb923c`, `glow: soft`. Re-check the picks (`./equin prototype options
<id>`) before porting a change; only those picks are implemented.

- The heading (`WebsiteHero`, "Everything is a plugin") sits in the flow; the
  picture starts just under it and its top edge melts into the page (a mask on
  the stage), so the heading's glow runs on into it.
- A pinned stage (one screen of the pane's viewport) draws the picture; eight
  chapter cards scroll over it (`internal/chapters.ts`, the prototype's copy
  verbatim). The picture has its own timeline p. A chapter stands at one place
  on it and holds there while its card is read, or spans a stretch of it: then
  its card is sticky and stays while the scroll plays the stretch (Customize: a
  feature removed, then the database swapped; Standalone apps: three builds lit
  one after the other, each for the same stretch). The fourth build, the
  personal system, lights as Personal OS's card comes in. A held step's height is in
  proportion to its stretch's length (`--ps-span`), so every stretch plays at one
  pace.
- The scroll never runs on a still picture behind a still card: a held card
  rests nowhere (the picture moves from the pixel it sticks to the pixel it
  lets go, then on at once), and the moves inside a span play back to back —
  a label shows up during a move, never in a pause of its own. Check a timing
  change with `e2e/still-scroll.ts` (`--page` the prototype's document URL to
  check it too).
- The scroll takes precedence over the pointer: a scroll parks it (nothing
  lights up under a cursor left on the picture) until it really moves again
  (`e2e/hover-yields-to-scroll.ts`). Labels never run off the stage, and app
  names never overlap (placed by importance, flipped to their other side, else
  hidden). While a build is shown only the apps it ships keep their names, in
  the build's orange; a lighter build names its apps ("Agent manager (light
  version)"). The personal system's apps keep plain names and the system is
  named once, by its own orange legend ("Your own system"). The first build
  lights while Standalone's card comes in, so it is whole as the card sticks.
  Once the builds show, the shared ground no longer answers the pointer: an
  app does, with what it would ship with on its own (its tower and the shared
  bricks it uses, by the builds' rule from a hash rather than the world's
  random stream), its name saying how many plugins that is.
- A brick turns ghost (edges only) through a fine dither, never in one frame
  (`renderer.ts`, the face shader).
- Where every brick is, is a pure function of p. Only the light plays on its
  own: bricks breathing, a band climbing the towers, the pointer's highlight
  (one plugin up close, a sub-system around the first app, a whole app once the
  city stands) and a click's ring.
- The chapter strip (segments filling as the page passes each chapter, the
  chapter's name) is pinned under the site header while the zoom is read; a
  segment jumps to its chapter. The header frosts once content scrolls under it
  (`WebsiteChrome headerGlass`).

## How it is built

React renders the markup ONCE (`components/plugin-system-zoom.tsx`: the hero,
then the memoised zoom with no props) and hands the DOM to imperative owners,
exactly as the prototype's script owned its page. Never let React re-render it.

- `internal/scroll.ts` — the scroll skeleton: the page's measures (`--ps-screen`,
  `--ps-head`), scroll → p, the cards' lit state, the chapter strip. Everything
  scrolls inside the PANE: reads go through the pane's scroll container
  (`findScrollParent`), never `window`. The skeleton mounts once the page's
  stylesheet applies (`dom/page-styles`): a tab reloaded in the background
  mounts before it, when no ancestor scrolls yet (`e2e/late-styles-scroll.ts`).
- `internal/world.ts` — the city, generated once from a fixed seed: the
  terraced ground, the towers (a few shapes, Mail as the first app, the Agent
  manager in the middle), the sub-systems of the foundation, the standalone
  builds. The ORDER of its random draws is part of the design: every brick's
  size and arrival comes from it.
- `internal/scene.ts` — the picture at p: the camera keys, every brick's place
  and colour per frame, the labels (HTML over the canvas), the pointer and the
  click. ONE rAF loop, only while the stage is on screen and the tab visible;
  p eases after the scroll's target.
- `internal/renderer.ts` — the WebGL side (three.js): one instanced shader for
  the bricks and the studs (faces, front edges, hidden edges), a floor grid and
  a soft bloom. three.js is this plugin's own dependency and loads only with
  the page's chunk.

Everything registered (the scroll listener, the pointer and click listeners,
the in-view watcher, the visibility listener, the rAF loop, the section-reach
observers) is disposed on unmount, and the GL context is handed back.

## The palette

The picture is light added to a black ground, the same in either mode, so:

- the scene's colours are declared once on `.plugin-system`
  (`components/plugin-system-zoom.css`): the CSS reads them for the labels, the
  scene reads the four it draws with from the root at mount;
- the page wears `pluginSystemNightTheme` (`internal/theme.ts`): the site
  theme's dark values pinned in both modes, for the heading, the chapter text
  and the site header over it.

This is the third such picture on the site (after the iceberg and the vision
zoom); it is not a precedent for a component's colour.

Analytics: each chapter card records `section_reach` as `plugin-system/<key>`
(`plugin`, `slots`, `infrastructure`, `app`, `customize`, `system`,
`standalone`, `personal-os`); the heading records `plugin-system/hero`.

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: The plugin system page of the equin website: the /about/plugin-system pane explaining how equin is put together as one scroll-driven isometric zoom out — a plugin as a glass brick, plugins landing in a slot, the shared infrastructure, one app rising on it, a feature removed and the database swapped, the whole city of apps, and standalone builds lit as subsets of it — eight chapters scrolling over a pinned WebGL stage with a chapter strip under the header, and its entry in the header's Learn menu. The plugin system page of the equin website on the server: its sitemap entry (WebsitePages.Page).
- Web:
  - Contributes:
    - `Pane.Register` "website-plugin-system"
    - `Website.LearnEntry` "Plugin system" → `PluginSystemNavItem`
    - `ThemeEngine.SubTheme` "plugin system night"
  - Uses:
    - `apps/deploy/analytics/collect.observeSectionReach`
    - `apps/website/shell.Website`
    - `apps/website/shell.WebsiteChrome`
    - `apps/website/shell.WebsiteHeader`
    - `apps/website/shell.WebsiteHero`
    - `apps/website/shell.WebsiteLearnLink`
    - `apps/website/shell.websitePagePart`
    - `primitives/css/script-var.defineScriptVar`
    - `primitives/css/theme-boundary.Theme`
    - `primitives/dom/auto-scroll.findScrollParent`
    - `primitives/dom/element-size.useResizeObserver`
    - `primitives/dom/in-view.createInViewWatcher`
    - `primitives/dom/input-mode.isFingerPointer`
    - `primitives/dom/page-styles.usePageStylesApplied`
    - `primitives/dom/scroll-reveal.revealElement`
    - `primitives/pane.defineRoute`
    - `primitives/pane.Pane`
    - `primitives/pane.useOpenPane`
    - `reports/render-loop.AnimationHost`
    - `ui/theme-engine.ThemeEngine`
  - Exports (values): `pluginSystemPane`
- Server:
  - Contributes: `apps.website.crawlable.page` "/about/plugin-system"
  - Uses: `apps/website/crawlable.WebsitePages`
- Core:
  - Uses: `apps/website/crawlable.defineWebsitePage`
  - Exports (values): `pluginSystemPage`
- Cross-plugin:
  - Uses tokens:
    - `ui/tokens/chart --chart-1`
    - `ui/tokens/color-palette --background`
    - `ui/tokens/color-palette --foreground`
    - `ui/tokens/color-palette --muted-foreground`
    - `ui/tokens/color-palette --primary`
    - `ui/tokens/density --space-2xl`
    - `ui/tokens/font-family --font-sans`
- Exemptions:
  - Exempts itself from:
    - `input-mode/no-raw-input-query` — `web/internal/scroll.ts` (sanctioned)
    - `e2e-harness/no-request-interception` — `e2e/late-styles-scroll.ts` (sanctioned)

<!-- AUTOGENERATED:END -->
