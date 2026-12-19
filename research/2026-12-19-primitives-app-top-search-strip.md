# App top search strip (shared) + Jukebox global song search

## Context

Decision D26 (dec-1797603643-dzmyio, option A): Jukebox's top band becomes a
global search over the whole library, designed on proto-1792801597-cohp0r
(`pane-header: search`, now the mock's default). The decision also asks for the
strip to be a shared app-shell piece, not a Jukebox one-off: "a pane-top strip
that holds an app's search in place of the title band, with the
glass-on-scroll".

Mail draws a search at its top today, but as its DataView's toolbar
arrangement (it filters Mail's one list). Jukebox searches the whole app (Listen
and Explore have no list), so results show in a panel. What both share is the
field (`primitives/search` `SearchInput`) and the idea of a top band with no
title; the band + panel are new.

## End-user API

```tsx
// jukebox/shell
<AppShellLayout sidebarSlot={…} bottomBarSlot={…} searchSlot={JukeboxShell.Search}>
  <FullPane />
</AppShellLayout>

// jukebox/search
JukeboxShell.Search({ component: JukeboxSearch })

function JukeboxSearch() {
  return (
    <TopSearch
      placeholder="Search 3,515 songs, artists and tags"
      query={q} onQueryChange={setQ}
      scope={<ScopeChips/>}            // optional row above the results
      sections={[ { key: "songs", label: "Songs", count: 27, items: [...] }, … ]}
      empty={<TopSearchEmpty title="Nothing matches “zzyzx”" … />}
    />
  );
}
// an item: { key, lead, title, meta, actions?, hint: "Play", onPick }
```

## Shared part (primitives/app-shell + search)

1. **`AppShellLayout searchSlot`** (`RenderSlot<AppShellSearchItem>`,
   `{ component }`). With a contribution, the shell draws `TopStrip` over the
   top of the content area (absolute, so pages scroll under it), and tells the
   panes through `SurfaceChromeContext.topStrip` that the strip stands in for
   the surface's top chrome.
   - The strip reserves the floating action bar's room on both sides (so the
     field stays centred on the pane) and is the bar's anchor.
   - The sidebar toggle: in the sidebar's brand row while the sidebar is open;
     at the strip's leading edge once it is closed (and on a phone).
   - Glass on scroll: a scroll-driven animation on a named timeline
     (`timeline-scope` on the content area, `scroll-timeline` on the pane's
     scroller under the strip), the same technique as the pane's
     floating header; fallback: masked always.
2. **PaneChrome under the strip**: a pane at the surface start with no
   ancestors drawn (a full-pane root) draws no header row; its scroller is
   padded by the strip's height (`--top-strip-h`), and sticky bars inside
   offset by it. A child pane (Back / ×) keeps its header.
3. **`TopSearch`** (app-shell `top-search` sub-plugin): the pill field
   (`SearchInput`, new `pill` appearance), `/` to focus, ↑↓ ↵ Esc, the results
   panel (non-modal popover anchored under the field, same width), sections
   with an uppercase label and count, rows (`Row`, lead / title + meta /
   actions + hint shown on the active row), an optional scope row and empty
   state. `Highlight` (matched text as `<mark>`) in `primitives/search`.
4. **Look in tokens**: new token group `ui/tokens/top-search` (strip height,
   field width / height / radius / fill / border / focus ring, panel radius /
   shadow / max height, row min height, mark fill), defaults referencing the
   palette; Jukebox's theme sets the mock's geometry.

## Jukebox

- `jukebox/search` (web + server):
  - songs: `useLive(jukeboxSongs, { where, limit })`, `where` = every word
    matches title, artist or a tag whose name contains it
    (`tags hasAny [ids]`); the page ranks the window (title start, word start,
    title, artist, tag, then newest) and shows 6, the count from the window.
  - artists / tags: filtered from `useJukeboxArtists` / `useJukeboxTags`.
  - recent searches: a small table + `liveCollection` + a record endpoint,
    written when a search is acted on (a pick, Show all).
  - picking: a song plays the matches from it; an artist / tag opens its pane;
    Show all opens the search pane.
  - scope: on a tag / artist / saved view pane, Everywhere / In <name>.
- Search pane `jukebox-search` (`search?q=&in=`): SongView over the same
  `where`, with a header (kicker, “q” title, count, artist / tag pills,
  Play all / Shuffle).
- The song lists lose their own search box.
- All songs gets its in-page title (the pane title band is gone).

## Verification

- `./equin build`; `compare-diff` dark per search state with a parts mapping
  for the strip, field, panel, rows; before/afters mock → app per state and
  main → build for Listen / All songs / a tag; Mail untouched (not on the strip).
- Unit tests: ranking + query → where; TopSearch keyboard (vitest).
