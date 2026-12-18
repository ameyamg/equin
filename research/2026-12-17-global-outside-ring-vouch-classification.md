# Outside-ring vouches, classified by shape

Date: 2026-12-17 · Base commit: `c808c4f222`

The lint `ui-kit/no-outside-ring` and the check `ui-kit:no-outside-ring-css`
refuse a ring painted past an element's border box. Both can be overridden
where the ring is drawn: `// eslint-disable-next-line ui-kit/no-outside-ring -- <why>`
in script, `/* outside-ring: <why> */` in CSS. The approved end state: no
feature writes a ring, and each ring is a role taken from a primitive. This
doc sorts every current vouch into the shape that role should take. It is the
input to part 2 (the halo primitive), part 3 (the panel-edge border) and
part 4 (closing the lint, so no vouch is left).

Search used:

```
rg -n 'eslint-disable.*no-outside-ring|outside-ring:' plugins sidequests gateway prototypes
```

At `c808c4f222` it returns **100 hits**: **69 vouches**, all classified below,
plus **31 hits** in the guard's own source, tests and docs (Appendix).
69 + 31 = 100. Only `plugins/` has hits; `sidequests`, `gateway` and
`prototypes` have none. Part 1 (the over-content `<Ring>` primitive, `css/ring`) removes six of the
13 over-content vouches; the same search after it returns **94** (63 vouches
+ 31 guard hits). See "What part 1 removed" below; the tables keep every row
as at the base commit so the line numbers stay checkable.

## Status: closed (part 5)

Parts 1 to 4 moved every vouch onto a primitive. Part 5 removed the vouch
forms: the CSS `outside-ring:` marker no longer exists, and the
`ui-kit:no-outside-ring-disable` check refuses any eslint directive naming
the lint. The search above now returns only the guards' own source, tests and
docs. The rule as it stands: ui-kit's `CLAUDE.md`, "Rings are drawn inside
the box".

## What part 1 removed

Moved onto `<Ring>` (an over-content ring), vouch deleted:

- `row-dnd.ts:116` `DROP_TARGET_RING`: its four wrapper uses draw
  `<DropRing />` (a `<Ring weight="thin">`); the table row and the file
  browser's scroller keep the constant, now an inset outline (own box).
- `canvas-frame-view.tsx:323` (prototype frame edge, `thin`).
- `peek-thumbs.tsx:166` (focused `regular` primary / resting `hairline` input;
  the drop shadow stays on the box).
- `desktop-preview.tsx:49` (`hairline` input).
- `pager.tsx:100` (active mini, `medium` primary).
- `replay-player.tsx:410` (`thin` border; the drop shadow stays on the box).

Also moved onto `<Ring>`, never vouched (already drawn over content by hand):
the cover frame's hairline (`cover-frame.tsx`) and the editor token's
selection ring (`token-frame.tsx`).

Over-content vouches left (7), and why part 1 did not take them:

- `void-caret.tsx:314` `CLAIMED_CUE`: `useCaretCueTarget()` returns a class
  for the claiming box, so `<Ring>` needs that hook to hand back a node (and
  its focus-visible 3px weight). An API change in the page editor's caret
  host; its own task.
- `record.css:256`, `layers-section.css:143`, `story/…/styles.ts:31, 97,
  98, 317`: plain CSS (an extension content page, a website stylesheet, a
  shadow-DOM copy of a prototype) a React primitive cannot reach; they need a
  CSS spelling of the role (a `::after` overlay) — part 4.

## What part 3 removed

All 13 own-box and all 6 panel-edge vouches (19), none kept:

- Own box: the graph nodes (`subgraph.ts:93, 95`, `task-graph.tsx:117`) now
  name an `emphasis: "strong" | "subtle"` and graph-canvas draws it as
  `state-ring outline-primary` / `state-ring-thin outline-primary/40`, so no
  caller passes a ring class (`ringClass` is gone). The task graph's selected
  node was a primary border plus a 30% glow; it is now the plugin graph's
  strong mark. The chord pad, the crop selection, the pager's window rects and
  close button and the story picture's fields and compact cards draw an
  `inset` shadow.
- `styles.ts:119` `.pgx` was not purely own-box: the sheet thumbnail's
  coloured header row (`.pgx.sh i`) fills its top edge, so its hairline is an
  `::after` overlay (the over-content shape in CSS), not an inset shadow.
- Panel edge: the overlay surface level is `border border-popover-border`
  (was `ring-1`); the companion panel and `needs-extension` switch `ring-0`
  for `border-0`, floating-action's collapsed variants restyle the border. The
  desktop peek thins the border (`border-[0.5px] border-input`); the dock,
  the tab ghost and the recorder's countdown disc draw a real border.
- `use-window-motion.ts:445` was not a lone panel edge: the window already
  drew its inner hairline on its `WindowEdge` layer (over its content), and the
  shadow's 0.5px layer was a second, dark contrast line outside it. Both are
  now on that layer: the contrast line as the outermost inset half pixel, the
  hairline just inside it.

Shapes:

1. **own-box**: a ring on the element's own box. It becomes an inset outline
   (`state-ring` / `state-ring-thin` + `outline-<colour>`, the base focus
   ring, `focus-ring*` / `focus-border*`, or an inset shadow / border).
2. **over-content**: a ring around a box whose children (an image, a page, a
   table, a snapshot) would hide an inset ring. It becomes an overlay layer
   inside the box, above its children (`<Ring>`).
3. **halo**: a glow, pulse or ring around something with no meaningful inside
   (a dot, a knob, a thin line or bar, a small button glow). The primitive
   reserves the spread as its own layout room.
4. **panel-edge**: the edge of a floating surface. It becomes a border of the
   surface primitive.
5. **other**: fits none of the above (see "Fits none of the shapes").

## Counts

| Shape | Vouches |
|---|---|
| own-box | 13 |
| over-content | 13 |
| halo | 27 |
| panel-edge | 6 |
| other (fits none) | 10 |
| **Total vouches** | **69** |
| Excluded (guard implementation / tests / docs) | 31 |
| **rg hits** | **100** |

## 1. own-box (13)

| file:line | Ring | Element and what it contains | Note |
|---|---|---|---|
| `plugins/apps/plugins/plugin-studio/plugins/graph/web/internal/subgraph.ts:93` | `FOCUS_RING = "ring-2 ring-primary"` | The focus node of the plugin graph. It is a graph-canvas node (`canvas-node.tsx`, a `SURFACE_LEVELS.raised` card holding an icon and a label), and the class reaches it through `ringClass`. | No opaque child. Becomes `state-ring outline-primary`. The constant is used only in `subgraph.ts`, in the mapping to `ringClass`. Better still, graph-canvas could own a `selected` / `emphasis` role, so callers never pass a ring class. |
| `plugins/apps/plugins/plugin-studio/plugins/graph/web/internal/subgraph.ts:95` | `ENTRY_RING = "ring-1 ring-primary/40"` | An entry-point node on the same canvas (same node card). | No opaque child. Becomes `state-ring-thin outline-primary/40`. |
| `plugins/tasks/plugins/task-graph/web/components/task-graph.tsx:117` | `border-primary ring-primary/30 ring-2` (selected) | The selected task node on the graph canvas (same node card: status icon and title). | No opaque child. Becomes `state-ring outline-primary/30`. Same primitive role as the two rows above. |
| `plugins/apps/plugins/chord/plugins/trainer/web/components/trainer.css:236` | `.chord-pad[data-picking]` `box-shadow: 0 3px 0 var(--chord-sunk), 0 0 0 2px fg/30%` | A chord pad button (90px tall) while a pressed digit selects it. It holds a 4px `::before` colour bar inset 11px, a numeral and a name. | No opaque child at the edge. Becomes an inset outline (`state-ring` equivalent in CSS: `outline: 2px solid …; outline-offset: -2px`). |
| `plugins/screenshot/web/components/crop-overlay.tsx:127` | `border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.5)]` | The crop selection's border box. It is empty: the image shows through it. | Not a state, a contrast edge. No children, so an inset 1px shadow (dark line inside the white border) works. |
| `plugins/apps/plugins/desktop/plugins/shelf/web/components/pager.tsx:124` | `shadow-[0_0_0_0.5px_color-mix(background 55%)]` | A window rectangle (an empty `<i>`, a few px) inside a pager mini-desktop. | A separator edge, not a state. No children: an inset 0.5px hairline or border works. |
| `plugins/apps/plugins/desktop/plugins/shelf/web/components/pager.tsx:148` | `shadow-[0_0_0_0.5px_var(--input),0_1px_3px_…]` | The 16px close button overhanging a mini-desktop's corner. It holds one icon. | The ring is the button's edge, beside its drop shadow. Becomes a 0.5px `border-input` inside the box. |
| `plugins/apps/plugins/website/plugins/pages/plugins/story/plugins/data-views/web/internal/styles.ts:85` | `.sfield` `inset 0 0 0 1px var(--acc), 0 0 0 3px acc/14%` | The search field in a static picture of the Claude app (shadow-DOM CSS string). It holds a transparent `<input>`. | A field focus mark: an inset 2px accent / `focus-border` style. See the website-picture note below. |
| `…/story/plugins/data-views/web/internal/styles.ts:119` | `.pgx` `0 0 0 1px rgba(0,0,0,.08), 0 .2em .8em …` | A page sheet inside an artifact thumbnail. It holds text lines on its own `#fff` fill. | A contrast edge. No opaque child, so an inset 1px shadow works. |
| `…/story/plugins/data-views/web/internal/styles.ts:173` | `.ren` `inset 0 0 0 1px var(--acc), 0 0 0 3px acc/14%` | The rename `<input>` in a menu row of the picture. | Field focus: inset only. |
| `…/story/plugins/data-views/web/internal/styles.ts:175` | `.msearch:focus-within` same pair | The menu's search box. It holds a transparent input and a clear button. | Field focus (`-within`): inset only. |
| `…/story/plugins/data-views/web/internal/styles.ts:241` | `.ccard` `0 0 0 1px var(--line)` | A compact card in the picture's sidebar grid. It holds a button with text on `#fff`, and no image. | A resting hairline. Becomes an inset 1px shadow or a 1px border. |
| `…/story/plugins/data-views/web/internal/styles.ts:242` | `.ccard:hover` `0 0 0 1px rgba(0,0,0,.18)` | The same card, hovered. | Same as the row above. |

Website-picture note: the ten `styles.ts` rows (here and under over-content)
are a stylesheet string in a shadow root. It is a verbatim port of prototype
`proto-1794207359-w7ez6h` that draws the Claude app, not equin. ui-kit
utilities and React primitives do not reach it, so "becomes a primitive" means
writing the same role in plain CSS there (an inset shadow, or a `::after`
overlay). Alternatively, part 4 can scope the lint so this one picture
stylesheet keeps its exemption.

## 2. over-content (13)

| file:line | Ring | Element and what it contains | Note |
|---|---|---|---|
| `plugins/primitives/plugins/data-view/web/internal/row-dnd.ts:116` | `DROP_TARGET_RING = "ring-1 ring-primary/40"` (at HEAD) | Accepting drop target. At HEAD it is used by `list-view.tsx:477` (a row wrapper around the row), `list-view.tsx:1970` and `grouped-sections.tsx:559` (a group or section around its rows), `drop-background.tsx:39` (a scroller background), `nested-table-view.tsx:382` (a table row) and `file-browser.tsx:818` (already `ring-inset`). | **Being fixed in part 1.** The working tree already makes the four wrappers `<DropRing />` (over-content) and the constant `state-ring-thin outline-primary/40` for the two own-box uses (table row, file browser). Listed under over-content because most uses are. |
| `plugins/page/plugins/editor/web/components/void-caret.tsx:314` | `CLAIMED_CUE`: `ring-1 ring-ring/50` (caret) / `ring-3 ring-ring/50` (focus-visible) | The caret cue a table claims. It is used only by `page/table/web/components/table-block.tsx:298`, on the table's box. The box holds the header fill and cell borders. | The comment says a fill flattens the header and cell borders, and an inset outline would be painted under or among those opaque header cells. So it needs an overlay `<Ring>` above the table's children, which caret-host could own as its "claimed cue" role. |
| `plugins/apps/plugins/prototypes/plugins/canvas/web/components/canvas-frame-view.tsx:323` | `shadow-2xl ring-1 ring-border` | A prototype frame on the canvas. It holds the frame's page (opaque `bg-background` iframe content). | The vouch itself says "inside, the frame's own page would cover it". Becomes `<Ring>` (hairline role). |
| `plugins/apps/plugins/desktop/plugins/shelf/web/components/peek-thumbs.tsx:166` | focused `0 0 0 2px var(--primary)`; else `0 0 0 0.5px var(--input)` (each with a drop shadow) | A peek thumbnail card. It holds a `WindowSnapshot` in an `overflow-hidden rounded-md` clip (opaque). | The snapshot would hide an inset ring. Becomes `<Ring>`: a selected role plus a resting hairline. |
| `plugins/apps/plugins/desktop/plugins/shelf/web/components/desktop-preview.tsx:49` | `shadow-[0_0_0_0.5px_var(--input)]` | The desktop miniature (`overflow-hidden rounded-lg`). It holds `DesktopWallpaper` and the scaled windows. | Cover hairline over opaque wallpaper: `<Ring>`. |
| `plugins/apps/plugins/desktop/plugins/shelf/web/components/pager.tsx:100` | active `shadow-[0_0_0_1.5px_var(--primary)]` | The active mini-desktop button (`overflow-hidden`). It holds the window rectangles, which can touch its edge. | Window rects would cover an inset ring at the edges. Becomes a `<Ring>` selected role. (The inactive state is already inset.) |
| `plugins/companions/plugins/browser-extension/plugins/recorder/web/internal/record.css:256` | `.rec-shot` `0 0 0 0.5px rgb(0 0 0/25%)` | A saved recording's 52×30 thumbnail (`overflow:hidden`). It holds an `<img>` with `object-fit: cover`. | Cover hairline over an image: a `::after` overlay (`<Ring>` equivalent in CSS). |
| `plugins/apps/plugins/deploy/plugins/analytics/plugins/sessions/web/components/replay-player.tsx:410` | `shadow-[0_0_0_1px_var(--border),0_18px_50px_…]` | The replay frame (`Clip`). It holds a URL bar and the replayed page (opaque). | `<Ring>` hairline. The frame also reads as a panel, but it is not floating. |
| `plugins/apps/plugins/website/plugins/landing/plugins/layers/web/components/layers-section.css:143` | `.website-shelf-feat:has(…:focus-visible)` `outline: 2px solid var(--primary); outline-offset: 2px` | A featured-app card that holds a picture. | The vouch says the card's picture would cover an inset ring. This is the focus role over content (`focus-ring-within` cannot show over the picture). Becomes a `<Ring>` focus role / `::after`. |
| `…/story/plugins/data-views/web/internal/styles.ts:31` | `.frame` `0 0 0 1px rgba(0,0,0,.1), 0 22px 50px …` | The Claude-window picture (`overflow:hidden`). It holds a sidebar and main pane with opaque fills. | Window hairline over opaque content: a `::after` overlay (website-picture note). |
| `…/story/plugins/data-views/web/internal/styles.ts:97` | `.card` `0 0 0 1px var(--line2)` | An artifact card (`overflow:hidden`). It holds the `.th` thumbnail (116px, opaque) and a caption. | The thumbnail would hide an inset ring at the top. Use a `::after` overlay. **Also a live bug in the native view, see below.** |
| `…/story/plugins/data-views/web/internal/styles.ts:98` | `.card:hover` `0 0 0 1px rgba(0,0,0,.2), 0 4px 14px …` | The same card, hovered. | Same as the row above. |
| `…/story/plugins/data-views/web/internal/styles.ts:317` | `.native .card:hover` `0 0 0 1px fg/22%` | The same card in the native data view. It holds a thumbnail with `fg 5%` fill and a caption. | Same as `.card`. **Live bug, see below.** |

## 3. halo (27)

| file:line | Ring | Element and what it contains | Note (spread) |
|---|---|---|---|
| `plugins/map/plugins/google/web/components/google-map-impl.tsx:681` | `ring-8 ring-primary/20` | The you-are-here dot on the map (20px, 3px white border, nothing inside). | Spread **8px**. An accuracy halo; the map pin overlay holds it. |
| `plugins/media/plugins/player/web/internal/media-player.css:446` | `.mp-dial:focus-visible .mp-needle` `0 0 10px primary, 0 0 0 2px fg-tint/55%` | The dial's needle (3px-wide line) inside `.mp-dial` (`overflow:hidden`, masked). | Spread **2px** (+10px glow). The needle was moved 2px down to make room. That is exactly the "reserve the spread" the primitive should do itself. |
| `plugins/apps/plugins/flashcards/plugins/round/web/components/round.css:63` | `0 0 0 2px var(--background), 0 0 0 3.5px var(--foreground)` | The pressed past-card segment: a 10px-tall bar inside its 22px button. | Spread **3.5px** (2px gap + 1.5px ring) around a thin bar. The vouch's reasoning is partly wrong (see below). |
| `plugins/debug/plugins/queue/web/components/run-strip.tsx:71` | current bar: `outline outline-2 outline-offset-1 outline-foreground` | One bar of the recent-runs chart: a 4–12px-wide button, no content. | Spread **3px** (1px offset + 2px). The strip pads `px-xs pt-xs` and does not clip. |
| `plugins/shell/plugins/health-report/web/internal/tone.ts:41` | `DOT_HALO_CLASS.live` `ring-3 ring-info/18` | The action bar's health dot. Used only in `health-report/web/components/health-dot.tsx:30`, on the dot span. | Spread **3px**. A status-light halo, keyed by tone. |
| `plugins/shell/plugins/health-report/web/internal/tone.ts:43` | `.attention` `ring-3 ring-warning/18` | Same dot. | 3px. |
| `plugins/shell/plugins/health-report/web/internal/tone.ts:45` | `.success` `ring-3 ring-success/18` | Same dot. | 3px. |
| `plugins/shell/plugins/health-report/web/internal/tone.ts:47` | `.failed` `ring-3 ring-destructive/18` | Same dot. | 3px. |
| `plugins/shell/plugins/health-report/web/internal/tone.ts:49` | `.neutral` `ring-3 ring-muted-foreground/18` | Same dot. | 3px. |
| `plugins/shell/plugins/health-report/web/internal/tone.ts:51` | `.faint` `ring-3 ring-muted-foreground/18` | Same dot. | 3px. All six belong in status-dot as a `halo` option. |
| `plugins/primitives/plugins/css/plugins/color-picker/web/internal/slider-track.tsx:20` | `ring-1 ring-black/40` (outside `border-2 border-white`) | The colour-picker thumb (16px knob filled with its colour). | Spread **1px**. A knob contrast ring: inside, it would eat the fill it shows. |
| `plugins/companions/plugins/browser-extension/plugins/recorder/web/internal/record.css:149` | `.rec-go` `0 0 0 3px rec-red/22%` | The round 30px Record button (holds one icon). | Spread **3px**. A permanent decorative glow. |
| `plugins/primitives/plugins/css/plugins/resizable/web/components/resizable.tsx:35` | `focus-visible:ring-1 ring-ring` (`ring-offset-background`) | The resize separator: a 1px line with a 4px `::after` hit area. | Spread **1px**. Focus on a line with no inside. |
| `plugins/primitives/plugins/diff-view/plugins/swipe-compare/web/internal/swipe-compare.tsx:246` | full: `shadow-[0_0_0_1px_rgb(0_0_0/0.25)]` | The 2px swipe divider over both images. | Spread **1px**. A line's contrast edge. |
| `plugins/primitives/plugins/diff-view/plugins/swipe-compare/web/internal/zoomed-compare.tsx:412` | same | The 2px swipe divider in the zoomed compare. | Spread **1px**. Same role as the row above, so one primitive call covers both. |
| `plugins/apps/plugins/sonata/plugins/transport-bar/web/components/play-button.tsx:46` | `PLAYING_GLOW` `0 0 0 6px primary/22%, 0 0 30px primary/45%` | The 48px play disc while playing (holds the icon button that fills it). | Spread **6px** (+30px blur glow). A "playing" state glow. It has an inside, but the glow is outward by design. |
| `plugins/apps/plugins/sonata/plugins/track-mixer/web/components/track-mixer-panel.tsx:109` | `0 0 0 3px color/20%` | A track's 14px colour dot button (empty). | Spread **3px**. A swatch halo. |
| `plugins/hints/web/components/hints.css:99` | `@keyframes hint-halo` 100%: `0 0 0 2px accent, 0 0 0 14px accent/0` | `.hint-halo`: the hints stage's own box placed over the target, in its own fixed layer (it does not contain the target). | Spread **2px ring + 14px pulse**. The stage already keeps the ringed box inside the window, i.e. it reserves the room. A halo role on the stage. |
| `plugins/apps/plugins/sonata/plugins/chord-chart/web/components/chord-chart.css:117` | `.chord-chart-beatline` `0 0 0 1px bg/60%` | The 2px playhead line over the chords. | Spread **1px**. A line's contrast edge, like the swipe divider. |
| `plugins/apps/plugins/sonata/plugins/progress/plugins/scrubber/web/components/progress-bar.tsx:467` | `PLAYHEAD_GLOW` `0 0 0 4px primary/35%, 0 0 16px primary` | The 16px white playhead knob on the rail. | Spread **4px** (+16px blur). A knob halo. |
| `plugins/apps/plugins/sonata/plugins/rich/plugins/rhythm-controls/web/components/hand-block.tsx:312` | enabled: `0 0 0 3px color/20%` | A hand's 14px colour chip toggle (empty). | Spread **3px**. Same role as the track-mixer dot. (Disabled is already inset.) |
| `plugins/apps/plugins/website/plugins/pages/plugins/story/plugins/essay/web/components/story-essay.css:306` | `@keyframes story-pulse` 50%: `0 0 0 6px hl/22%` | The essay's next-step buttons (text buttons). | Spread **6px** pulse. A call-to-action pulse. |
| `plugins/apps/plugins/website/plugins/live-demo/web/components/demo-site-bar.css:72` | `.demo-site-bar-cta:hover` `0 0 0 3px primary/36%` | The Download call-to-action button (text). | Spread **3px** hover glow. |
| `plugins/apps/plugins/website/plugins/pages/plugins/apps/web/components/apps-gallery.css:301` | `@keyframes website-app-focused` 0–45%: `0 0 0 3px primary/35%` | A deep-linked app card (a card with a picture). | Spread **3px**. A transient arrival pulse, together with `border-color` going primary. It could instead be an over-content `<Ring>` (the card has a picture), but it is a glow outward, not an edge. |
| `plugins/apps/plugins/website/plugins/pages/plugins/apps/web/components/apps-gallery.css:305` | same keyframe 100%: `0 0 0 3px primary/0%` | Same. | The faded end of the row above. Same call. |
| `plugins/apps/plugins/website/plugins/landing/plugins/layers/web/components/layers-section.css:288` | `.website-shelf-all:hover` `0 0 0 4px primary/30%` | The All-apps button (text + arrow). | Spread **4px** hover glow. |
| `plugins/apps/plugins/website/plugins/pages/plugins/foundations/web/components/iceberg.css:652` | `.iceberg-expander:hover` `0 0 0 4px blue/18%, 0 8px 28px …` | The fixed Expand-all pill (20px from the viewport corner). | Spread **4px** hover glow. |

Spreads seen: 1px (5 sites), 2px (2), 3px (13), 3.5px (1), 4px (3),
6px (2), 8px (1), plus blur glows of 10–30px on top (play disc, playhead knob,
needle) and a 14px animated pulse (hints). A halo primitive with
`spread: 1 | 2 | 3 | 4 | 6 | 8` (the 3.5 can become 4) and an optional blur
covers all of them.

## 4. panel-edge (6)

| file:line | Ring | Element and what it contains | Note |
|---|---|---|---|
| `plugins/primitives/plugins/css/plugins/ui-kit/web/theme/surface.ts:74` | `ring-1 ring-popover-border` (the `overlay` surface level) | Every overlay panel (menus, popovers, dialog panels), portaled. | The canonical case: becomes a real 1px border of the overlay surface (as the `float` level already does). |
| `plugins/apps/plugins/desktop/plugins/windows/web/hooks/use-window-motion.ts:445` | `SHADOW_FOCUSED` / `SHADOW_UNFOCUSED` / `SHADOW_PEEKED` each start `0 0 0 0.5px rgba(0,0,0,.6–.7)` | A floating desktop window (titlebar + app content). | The window's 0.5px edge beside its drop shadow. A window-surface border. |
| `plugins/apps/plugins/desktop/plugins/windows/web/components/tab-drag-overlay.tsx:20` | `GHOST_STYLE.boxShadow` `0 0 0 0.5px oklch(…/14%), 0 10px 24px …` | The dragged tab's ghost: a fixed box holding the tab label. | Floating chip edge, a surface border. |
| `plugins/apps/plugins/desktop/plugins/shelf/web/components/shelf.tsx:56` | `PEEK_CHROME` `ring-0` + `shadow-[0_0_0_0.5px_var(--input),0_16px_40px…]` | The shelf's peek panel (a `FloatingSurface` over the shared overlay panel). | Replaces the overlay panel's ring with a hairline shadow. Becomes a variant of the overlay surface's border (hairline width / colour as tokens). |
| `plugins/apps/plugins/desktop/plugins/shelf/web/components/shelf.tsx:230` | `shadow-[0_0_0_0.5px_rgba(0,0,0,0.12),inset…,0_10px_30px…]` | The floating dock: frosted glass holding the app tiles, pager and clock. | Floating chrome edge: a `float` surface border. (`max-[760px]:overflow-hidden` on the dock clips only its contents, not its own shadow.) |
| `plugins/companions/plugins/browser-extension/browser-extension/content.ts:66` | `.countdown span` `0 0 0 1px rgba(255,255,255,.12)` | The recorder countdown disc (120px, number inside, backdrop blur), centred in a fixed full-viewport layer, in a content-script shadow root. | A floating disc's edge. It is outside React and ui-kit (a content script's CSS string), so a plain `border` there, or the lint scoped away from it in part 4. |

## Fits none of the shapes (10)

### Cut-outs (7)

A ring in the ground colour around a small badge or dot that overhangs another
element, so it reads as cut out of what it overlaps. It is not a mark and not
an edge. Its whole point is to paint over its neighbour, so it must not
reserve layout room the way a halo does. Drawn inside, it would only shrink
the badge. If an ancestor clips, it cuts the badge and the ring together, so
clipping is not the risk here. Suggested primitive: an
`Overhang` / badge-placement role (Pin `outset` plus a `cutout` colour from
the surface's ground) that owns the ring, so features stop spelling it.

| file:line | Ring | Element | Ground colour |
|---|---|---|---|
| `plugins/media/plugins/player/web/internal/media-player.css:139` | `.mp-badge` `0 0 0 2px popover/80%` | The settings badge overhanging the gear button (`top:-3px; right:-6px`). | Popover. |
| `plugins/audience/plugins/developer-mark/web/components/developer-mark.tsx:41` | `ring-2 ring-background` | The developer mark placed over a control's corner. | Page background. |
| `plugins/shell/plugins/notifications/web/components/bell-button.tsx:140` | `ring-2 ring-chrome-mask` | The unread-count pill on the bell. | Chrome mask. |
| `plugins/primitives/plugins/avatar/web/components/avatar.tsx:272` | `ring-background` + `DOT_CUTOUT[size]` widths | An avatar's status dot, overhanging the disc bottom-right. | Background. Already a primitive: the cut-out is internal to `Avatar`. Only the lint needs a way to know it. |
| `plugins/apps/plugins/places/plugins/places-map/web/components/page-overlay-panel.tsx:531` | `ring-2 ring-background` | The number badge overhanging a place's photo (`Pin … outset`). | Background. |
| `plugins/apps/plugins/deploy/plugins/analytics/plugins/sessions/web/components/journey-bar.tsx:319` | `shadow-[0_0_0_1.5px_var(--card)]` | A 17px page marker overhanging the journey bar. | Card. |
| `plugins/apps/plugins/flashcards/plugins/ask/web/components/ask.css:41` | `.fc-ask-btn[data-earlier]::after` `0 0 0 2px var(--card)` | A 6px "asked before" dot inside the Ask button (6px from its corner). | Card. It cuts the dot out of the button's tinted fill. It sits inside the button's box, so it is a dot halo in ground colour. Halo is the next-closest shape. |

### Spreads that are not rings (3)

A spread `box-shadow` used for something other than an edge. The classifier
cannot tell it from a ring.

| file:line | Declaration | What it is |
|---|---|---|
| `plugins/primitives/plugins/overlay/plugins/image-viewer/web/components/viewer-chrome.tsx:715` | `shadow-[0_0_0_999px_rgb(0_0_0/0.45)]` | The minimap's dimmer: the marked rectangle throws a 999px spread to darken everything around it, cropped on purpose by the surrounding `Clip`. Clipping is the intended effect. It should become a scrim / spotlight primitive (the same trick as `hints.css` `.hint-spot`'s `200vmax`), or four placed rects like `crop-overlay.tsx`. |
| `plugins/apps/plugins/sonata/plugins/sources/plugins/chord-grid/web/chord-grid.css:43` | `[data-now]` `0 0 0 2px primary/14%` (same colour as its background) | Paint padding: widens a token's highlight 2px past its glyphs without moving the monospaced text. A highlight box, not a ring. Could become `outline: 2px solid <same colour>` with `outline-offset:0`, which is still outside, so a text-highlight primitive (or a `::before` inset −2px) is the real fix. |
| `plugins/apps/plugins/sonata/plugins/sources/plugins/chord-grid/web/chord-grid.css:50` | `[data-sounding]` `0 0 0 2px primary/8%` | Same as the row above, for the now-sounding token. |

## Vouches whose reasoning looks wrong (live bugs)

1. **`…/story/plugins/data-views/web/internal/styles.ts:97` and `:317`: the
   native data view's gallery cards (website story page). Likely clipped.**
   - Both vouches say "the cards sit in the grid's gaps". In the native view
     (`.cl.native`, `app.ts:498-500`) the grid sits in
     `.nsc > .dvbody > .ag`.
   - `.nsc` is `overflow-y:auto; overflow-x:hidden` and also has a
     `mask-image`, so nothing outside its box paints.
   - `.native .page` sets `padding:0`, and neither `.nsc` nor `.dvbody` pads.
   - So the left edge of the first column, the right edge of the last column,
     and the top edge of the first row (when no group header precedes it) sit
     flush on the scroller's edge. Their 1px outside ring is cut there, on
     every side the cards touch the box.
   - It affects the resting hairline, since `.native .card` overrides only
     `background` and `border-radius` and so keeps `.card`'s
     `0 0 0 1px var(--line2)` (line 97). It also affects the hover hairline
     (line 317).
   - Gaps (12px) only protect edges between cards.
   - Evidence is from the CSS only; not measured in a browser. The over-content
     fix (a `::after` overlay) removes it.
   - The non-native `.card` sits in `.page` with `padding: 30px 36px` and is
     fine.
2. **`plugins/apps/plugins/flashcards/plugins/round/web/components/round.css:63`:
   reasoning inaccurate, probably not clipped.**
   - The vouch says "the 3.5px ring stays within the button's box". That holds
     vertically (10px bar in a 22px button) but not horizontally: the bar is
     `flex:1` across the button's full width, so the ring spills 3.5px past the
     button on both sides.
   - Between segments the 4px gap holds it. The first and last segments spill
     past `.fc-segs` into `.fc-study-bar`'s neighbours.
   - No clipping ancestor was found there, but the reason given is not why it
     survives.

No other vouch was found to be clipped. Two nearby things checked out:

- `shelf.tsx:230`: the dock's `max-[760px]:overflow-hidden` would clip the
  pager's overhanging close button (`pager.tsx:148`, `-top-1.5` against the
  dock's 6px padding). But the pager is `max-[760px]:hidden` at the same
  breakpoint, so it never happens.
- `media-player.css:446`: the needle's ring fits the dial's clip exactly,
  with 2px reserved.

## Appendix: excluded hits (31)

These are the guard's own implementation, tests and docs. They mention the
syntax but vouch for no drawn ring.

| File | Lines | Count |
|---|---|---|
| `plugins/primitives/plugins/css/plugins/ui-kit/CLAUDE.md` | 171, 174 | 2 |
| `plugins/primitives/plugins/css/plugins/ui-kit/check/index.ts` | 26, 60 | 2 |
| `plugins/primitives/plugins/css/plugins/ui-kit/check/no-outside-ring-css.scan.ts` | 20, 27, 31 | 3 |
| `plugins/primitives/plugins/css/plugins/ui-kit/core/outside-ring.ts` | 372, 377, 380 | 3 |
| `plugins/primitives/plugins/css/plugins/ui-kit/core/outside-ring.test.ts` | 101, 115, 123, 130, 145, 154 | 6 |
| `plugins/primitives/plugins/css/plugins/ui-kit/lint/index.ts` | 49 | 1 |
| `plugins/primitives/plugins/css/plugins/ui-kit/lint/no-outside-ring.ts` | 199, 207, 213, 214, 216, 218, 316, 325 | 8 |
| `plugins/primitives/plugins/css/plugins/ui-kit/lint/no-outside-ring.test.ts` | 29, 200, 207, 213, 217, 221 | 6 |
| **Total** | | **31** |

Check: 13 + 13 + 27 + 6 + 10 = 69 vouches, plus 31 excluded = 100 rg hits
at `c808c4f222`.
