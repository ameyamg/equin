# Jukebox step 3 — the player (`apps/jukebox/player`)

## Context

Step 3 of the Jukebox plan (`research/2026-12-11-apps-jukebox.md`,
task-1796960002-5iqa58). Steps 1 (YouTube Mix in `integrations/youtube`) and 2
(library-core: songs, artists, tags) are on main. This step makes songs play:
one YouTube player for the app that outlives its views, a queue, a persistent
player bar, a queue panel, a video viewport, the OS media session, YouTube
autoplay (the Mix after the last song) and a ledger of dead videos. The
library UI (step 4) starts playback through what this step exports.
Prototype: proto-1792801597-cohp0r (`usePlayer`, the `.player` footer, the
`.queue` and `.video` popovers).

## Design

### Playback outlives the views: a background music source that renders

The background music service (`music/background`) already owns "music that
outlives an app's views": its root (`Core.Root`, elected host) runs the
current source's `usePlayer` hook, the music button lists it, Keep playing
across apps applies, one page plays at a time. But a YouTube player is an
iframe — a hook cannot render one. So the service gains a second way to
declare a source's player:

- `BackgroundMusicSource` = `{ usePlayer }` **or** `{ Player: ComponentType<BackgroundMusicPlayerProps> }`
  (a union: exactly one). The root renders `<Player playing gain />` where it
  called the hook today (current, or warm while the panel is open).

Jukebox's source (`id: "jukebox"`, kind "Songs", `ownsMediaSession: true`,
`ownVolume: true` — YouTube's own level):

- `Player` (rendered at the page root) portals `<YouTubePlayer>` into a
  **stage** element and parks the stage off-screen on `<body>` — Sonata
  recording's pattern (`placeStage` / parking box / `Element.moveBefore`). The
  video card in the app is only a viewport the stage is moved into and out of,
  never reloaded.
- Stopping the service (or another source taking over) unmounts `Player`: the
  iframe goes, the queue stays; Play again loads the current entry.

### The queue store (`player/web/internal/store.ts` + pure `core/queue.ts`)

One page-global store (like the service's own: one music per page), its
transitions a pure, unit-tested reducer:

```ts
QueueSong  = { id, title, artist, artistId, youtubeId, url }   // a JukeboxSong subset
QueueState = { entries: { key, song }[], index, scope: string | null,
               mix: { seed: QueueSong } | null, refused: Set<videoId> }
events: play-list(songs, start, scope) · play-next(song) · add(song) · next · previous ·
        jump(i) · ended · refused(videoId) · mix-started · back-from-mix
```

- `play-list` drops songs with no YouTube id and known-dead videos
  (`videoStatus` gone / not-embeddable); the start song stays first.
- `ended` / `next` at the last entry: with **Autoplay** on → `mix` = the last
  song (the player switches to `playlist={{ list: youtubeMixList(seed), index: 1 }}`);
  off → stops (service `pause`).
- In the Mix, next / previous / jump-to-pick are the controller's
  `next()` / `previous()` / `playAt(i)`; previous at the Mix's first pick
  returns to the queue's last song.
- Autoplay on/off is a config (`jukebox.player`, `autoplay`, default true),
  registered web + server, so it persists.

### Dead videos (`player/server`, table `jukebox_videos`)

A ledger like `apps/chord/video-availability`, smaller: one row per YouTube
id with the player's evidence (status, code, at) and oEmbed's (status, code,
at), and a resolved `status` written with them (`resolveStatus`, pure: oEmbed
`gone` wins, else the player's decided verdict, else oEmbed's).

- `POST /api/jukebox/videos/:videoId/refused { code }`: the player's `onError`.
  Records the player's verdict (`statusFromPlayerCode`: 100 gone, 101/150
  not-embeddable; 2/5 undecided) and asks oEmbed (`checkOembed`) too, so a
  5 on a removed video is still named.
- The songs window (library-core) gains `videoStatus` (a LEFT lookup on
  `jukebox_videos` by `youtubeId` → `ok | gone | not-embeddable | null`), so
  the library dims dead songs live and the queue skips them. The table lives
  in library-core (the join needs it there); the endpoint + oEmbed in player.
- The queue skips a refused entry at once (reported, then `next`), and the
  Mix `next()`s past a refused pick.

### UI (`player/web/components`)

- **Player bar** — contributed into a new `JukeboxShell.Footer` render slot
  the shell layout renders under the pane: cover (thumbnail; click toggles
  Video), title, artist (→ nothing yet: step 4 owns the artist route; plain
  text now), ⏮ ▶/❚❚ ⏭, "Playing from <scope> · n / N" or "∞ YouTube autoplay ·
  after <song>", ＋ Save (a Mix pick not in the library → `addSong`, inbox),
  ∞ Autoplay, ≡ Queue, ▣ Video toggles. Reports the app on screen
  (`useMusicSource("jukebox", { shown: useSurfaceShown() })`).
- **Queue panel** — popover over the bar: up next (from the current entry,
  dead ones marked), jump on click, "∞ Then YouTube's Mix keeps playing"; in
  the Mix: the picks (`state.playlist.ids`), each "In your library" (looked up
  in the songs window by `youtubeId`) or "From YouTube".
- **Video** — a 16:9 card over the bar holding the stage viewport.
- **Media session** — `useMediaSession` with title, artist, play / pause /
  next / previous, only while the source is current.

### Exports for the library (step 4)

`useJukeboxPlayer()` → `{ playList(songs, startIndex, scope), playNext(song),
addToQueue(song), nowPlaying: { songId, youtubeId } | null }`, and
`QueueSong` / `queueSongOf(JukeboxSong)`.

## Files

- `music/background`: `web/slots.ts` (union), `web/components/background-music-root.tsx`.
- `apps/jukebox/plugins/shell`: `web/slots.ts` (Footer), layout renders it.
- `apps/jukebox/plugins/library-core`: `jukebox_videos` table + `videoStatus`
  lookup; `youtubeId` listed (filterable) for the Mix's library lookup.
- `apps/jukebox/plugins/player` (new): core (queue reducer, endpoint, config),
  server (refused endpoint, config register), web (store, Player, bar, queue,
  video, media session, `useJukeboxPlayer`).

## Verification

- Unit: queue reducer (play-list filtering, next / ended / mix hand-over,
  play-next / add, previous out of the Mix, refused skip), `resolveStatus`.
- Build; import the Oct 24 snapshot into the worktree DB; drive the deploy
  with `browser_*`: a 3-song queue plays through (seek near the end), a dead
  video (an id oEmbed answers 404) is skipped and its row's `videoStatus`
  becomes gone, the queue end hands over to the Mix, playback continues while
  switching to another app and back.
