# Jukebox — a music library app (from the ♪ bookmarks prototype)

## Context

The user keeps ~3,600 songs as Chrome bookmarks in a `♪` folder (94% YouTube),
organised as `genre / (_mood) / artist` folders plus dated `After YYYY/MM/DD`
inbox folders. Prototype `proto-1792801597-cohp0r` (data in its `data.js`)
validated an app on top of it:

- The folder tree is really two things: **tags** (genre › mood/scene, nested)
  and **artists** (person, band, composer, franchise). The prototype splits
  them; `_`-prefixed folders and a hand list (`Francais` under Rap,
  `Techno, trance,...`, `30s`, …) are tags, letter buckets (`F`, `H`) and
  non-music (`WF`, `TODO`, `Playlists`) are dropped.
- **Sidebar**: Listen · All songs · Inbox · Explore, a **Views** section, then
  the **tag tree** (neutral label icon, no colours) with **artists nested under
  their tag** — single-song artists hidden, at most 6 shown, "N more artists".
- **Song view** = a DataView: search, group by artist / genre / year saved /
  source, sort, year filter, list + grid, collapsible groups with "play group",
  hover row actions (play next, add to queue, go to artist, open on YouTube).
  Tag header: cover, counts, Shuffle — no sub-tag pills (the sidebar has them).
- **Views** (sidebar + Listen shelves): This month years ago, Forgotten gems
  (saved ≤ 2015), Recently saved, Not on YouTube.
- **Player**: persistent bar, queue, video toggle; deleted videos skipped and
  dimmed; when the queue ends, **YouTube autoplay** continues with YouTube's own
  Mix (`loadPlaylist({ list: "RD" + videoId })`), with "＋ Save" on a pick not
  in the library.
- **Inbox** (file new finds under an artist or tag, suggested from known
  artists) and **Explore** (genre × year heatmap, top artists, housekeeping).

Decisions taken with the user:

- **A new app, `apps/jukebox`** — not inside Sonata (Sonata's songs are scores;
  the jukebox is a listening library). Sonata's *patterns* are reused.
- **One-time import of today's bookmarks.** The app knows nothing about Chrome
  or bookmarks: it has a generic import (songs with title, url, artist, tag
  paths, added date); the bookmarks → import-file conversion is a throwaway
  script run once. Future songs are added **in the app** (paste a link, ＋ Save
  from autoplay).

## Architecture

App per the `create-app` skill: `plugins/apps/plugins/jukebox/` is an empty
namespace; everything is a sub-plugin. Category `music`.

| Sub-plugin | Role |
|---|---|
| `shell` | `jukeboxApp = defineApp(...)`, `Apps.App`, `AppShellLayout sidebarSlot=…` (Mail's layout, not Places' full-bleed one) |
| `library-core` | Entities, tables, tag tree, live collections, endpoints (add/edit/delete song, set artist/tags), import CLI |
| `player` | Queue store + the one `<YouTubePlayer>`, mounted as a `BackgroundMusic.Source` so playback outlives views; player bar, queue panel, media session, YouTube autoplay; dead-video ledger |
| `library` | Sidebar (views, tag tree + nested artists) and the song DataView, tag/artist headers, row/group actions |
| `listen` | Listen home (stations = root tags, shelves) and the saved views |
| `inbox` | Untriaged songs + filing (artist/tag suggestions), add-song-by-link |
| `explore` | Heatmap, top artists, housekeeping (dead videos, duplicates) |

### Data model (`library-core`)

- `jukebox_songs` (`defineEntity`): `id` (stamped id kind), `title`,
  `url`, `youtubeId` (nullable, from `youtubeVideoId` in
  `integrations/youtube/core`), `source` (youtube / soundcloud / bandcamp / …,
  from the url host), `artistId` (nullable FK), `tags` (jsonb `string[]` —
  `tagsField`, the Places precedent), `inbox` (bool: not yet triaged),
  `addedAt` (the bookmark's date on import, now() after), timestamps. Unique on
  `url` (re-running the import is idempotent).
- `jukebox_artists`: `id`, `name` (unique, case/accents-insensitive key).
- `jukebox_tags`: a `tag-tree` tree (`tagTreeEntityRef` + `defineTagTree` +
  `defineTagTreeTable`, `serveTagTree` with a `TagCarrier` that rewrites
  `jukebox_songs.tags` on delete — copy `places-core/server/internal/tag-carrier.ts`).
- Derived on the server, exposed as **single-valued groupable fields** (DataView
  groups one value per row; a `tags` field is not groupable — see
  `data-view` research): `artist` (name via join), `genre` (the song's root
  tag), `year` (date grouping on `addedAt`).
- Artist placement in the sidebar is **derived**, never stored: an artist nests
  under each tag that is the most specific tag of at least one of its songs.

### Import (once)

- `library-core` ships a generic `./equin jukebox import <file.json>`: a list of
  `{ title, url, artist?, tags: string[][] (paths), addedAt, inbox? }`, upserted
  by url, tag paths created with `ensureTagPath`, artists by name.
- The bookmarks → JSON conversion reuses the prototype's rules (title cleanup,
  "Artist – Title" split, folder → tag / artist / drop, `After …` → `inbox`). It
  is run once from scratch space and **not committed**. Expected result = the
  prototype's model: 75 tags, 272 artists, 237 inbox songs, and its song count
  (the 3,602 bookmarks minus the dropped folders).

### Playback (`player`)

- Precedents: Sonata's `background-music` (a `BackgroundMusic.Source` whose
  `usePlayer` runs at the page root) and `recording` (the iframe parked
  off-screen and moved into a viewport with `Element.moveBefore`, never
  reloaded). `ownsMediaSession: true` + `useMediaSession` for next/previous.
- `integrations/youtube` controller is single-video today: add playlist / Mix
  support (`loadPlaylist`, `nextVideo`, `previousVideo`, `playVideoAt`,
  `getVideoData`, `getPlaylist`/`getPlaylistIndex`, a current-video change
  signal; `ready.videoId` follows the playing video). A separate step.
- Dead videos: a ledger like `apps/chord/plugins/video-availability`
  (`checkOembed` from `integrations/youtube/server` + the player's `onError`
  100/101/150), so the song view can dim them and the queue skip them.

### Song view (`library`)

- `liveCollection("jukebox.songs")` + `serveCollection`, `liveDataSource(…,
  { searchable: ["title", "artist"] })`; template:
  `apps/sonata/plugins/library/web/components/song-library.tsx`.
- Views `list` + `gallery`; `cover` = YouTube thumbnail; group-by
  artist/genre/year/source seeded in `config/apps/jukebox/…jsonc`.
- Scope per sidebar selection via `source.scoped({ where })` (tag incl.
  descendants, artist).
- `defineItemActions`: primary = play; revealed = play next, add to queue,
  go to artist, open source. `headerActions` = play group (reads the group's
  songs from the server, not the loaded page).
- **Data-view gaps** (small extensions, in the step that needs them): an image
  avatar in a group header (`DataViewSectionIdentity`), and possibly
  relative-date filters for "This month, years ago".
- Sidebar: Mail's `mail-sidebar.tsx` composition — `DataViewViewList` for the
  views, `TagPickerPanel` (custom `TagPickerSource` to interleave artist rows,
  as Mail does for labels) or `primitives/tree`.

## Steps (child tasks, supervised from this conversation)

Each step is one child task. It builds, verifies on its own deploy and reports
back; steps marked *design* write their own plan first.

1. **YouTube Mix support in `integrations/youtube`** — runs in parallel with 2.
   Controller playlist/Mix API above, without breaking Chord/Sonata. *design*
2. **Jukebox foundation + import** — app skeleton, `library-core` (tables, tag
   tree, artists, live collection, endpoints), the import CLI, then the
   one-time import of the bookmarks (into main's data only after the user
   approves the counts). *design*
3. **Player** (after 1 + 2) — queue store, `BackgroundMusic.Source`, player
   bar, queue panel, video viewport, media session, YouTube autoplay + ＋ Save,
   dead-video ledger. *design*
4. **Library UI** (after 3) — sidebar (views, tag tree, nested artists with the
   6-cap / single-song rule), song DataView, tag & artist headers, row and
   group actions, group-header avatar extension.
5. **Listen + views + Inbox** (after 4) — Listen home, the four views, Inbox
   filing with suggestions, add a song by pasting a link.
6. **Explore** (after 5) — heatmap, top artists, housekeeping.

Each step stays unpushed until the user reviews it (`./equin push` only on the
user's go).

## Verification

- Per step: `./equin build`; drive the step's own deploy with the `browser_*`
  tools; `./equin test` for the plugins touched; `register_before_after` for UI
  steps.
- After step 2: `query_db` counts match the prototype (songs, tags, artists,
  inbox) and re-running the import changes nothing.
- After step 3: a queue plays through, a deleted video is skipped, the queue end
  hands over to YouTube's Mix, playback survives switching panes and apps.
- After step 4–6: compare against the prototype with
  `apps/prototypes/plugins/compare/e2e/compare-diff.ts --name proto-1792801597-cohp0r`.

## Step 2 design — foundation + import (task-1796959992-a6h2bn)

- `apps/jukebox` (empty namespace + `data-dirs`-less: nothing on disk yet),
  `shell` (defineApp `jukebox`, category `["Leisure", "Music"]`, sidebar-less
  shell around the full-pane renderer, a placeholder index pane showing the
  library's counts — step 4 replaces it with the library and its sidebar).
- `library-core`:
  - id kinds `jsong` / `jart` / `jtag`.
  - `jukebox_songs`: the fields above plus `primaryTagId`, a STORED generated
    column `tags->>0` (server-only), the key the genre lookups join on.
    Unique on `url`.
  - `jukebox_artists`: `name` + `nameKey` (lowercase, accents stripped, every
    non-alphanumeric run one space — the prototype's `norm`), unique on the key.
  - `jukebox_tags`: a tag-tree tree, base columns only; carrier rewrites
    `jukebox_songs.tags` on delete (parent replaces, dropped at the root, no
    duplicate).
  - `jukebox.songs` (window): listed `title`, `artist`, `genre`, `source`,
    `tags`, `inbox`, `addedAt`; carried `id`, `url`, `youtubeId`, `artistId`.
    `artist` = a LEFT lookup on `jukebox_artists`; `genre` = the root of the
    song's first tag through three chained LEFT lookups on `jukebox_tags`
    (tag, its parent, its grandparent) — exact for a tree three levels deep
    (today's is two). Both are real joins, so an artist rename or a tag
    rename / move reaches the rows through the change feed.
  - `jukebox.artists.all` and `jukebox.tags.all` (whole sets).
  - Endpoints: `POST /api/jukebox/songs` (add: url, title, artist?, tags?;
    lands in the inbox), `PATCH /api/jukebox/songs/:id` (title, artist by name
    — found by key or created, null clears —, tags, inbox), `DELETE
    /api/jukebox/songs/:id`. An artist left with no song is deleted with the
    write that orphaned it.
  - `./equin jukebox import <file.json>`: `{ songs: [{ title, url, artist?,
    tags: string[][], addedAt, inbox? }] }`, one transaction, `ON CONFLICT
    (url) DO NOTHING` (a re-run inserts nothing and never overwrites an edit);
    tag paths via the tag-tree engine's path creation, artists by key.
- The bookmarks → import file conversion: a scratch script (not committed).
