# Jukebox — one play queue for every tab and device (server-synced)

## Context

The music button's panel showed a Jukebox song playing (in another browser tab), and
"Open in Jukebox" landed on a player bar reading "Nothing playing": the queue
(`apps/jukebox/player/web/internal/store.ts`) is per-page memory, seeded once from
localStorage (`saved-queue.ts`). Only `music/background`'s BroadcastChannel mirrors
the *title* across tabs. The user wants the Spotify Connect model: **one queue per
account, every tab and device shows it and drives it, one page makes sound, "Play
here" moves playback.**

## Design

### State: one server row, one live value

- `jukebox_playback` — a singleton `pgTable` (table-mirror's `singleton boolean pk
  check` idiom) in a new `server/internal/tables.ts` of `apps/jukebox/player`:
  - `queue` — `parsedJson(QueueState)` (the existing core type; entries `cappedList`
    at 10 000 — a whole-library shuffle is ~3.5k).
  - `active` — `parsedJson(ActivePlayer | null)`: `{ pageId, device, playing,
    position: { seconds, at }, changedBy }` — the page making sound, as it last
    reported, and who wrote the `playing` last.
  - `revision`, `updated_at`.
- `jukeboxPlayback = liveValue("jukebox.playback", …)` in `player/core`, served
  `source: "db"` (`reads: [_jukeboxPlayback]`). It serves a **window** of the queue
  (50 before the current entry, 250 after — `saved-queue.ts`'s window) plus
  `total` and `position`, so a 3.5k queue never ships whole on each skip.

### Writes: the core reducer, run by the server

- `POST /api/jukebox/playback/queue` — body a `QueueOp` discriminated union:
  `play-list {songs, start, scope}`, `enqueue {song, where}`, `next {from}`,
  `previous {from}`, `jump {key}`, `refused {key}`. The handler locks the row
  (`SELECT … FOR UPDATE`), applies the **existing pure reducer**
  (`player/core/internal/queue.ts`; `jump` gains a by-key form, `next`/`previous`
  carry the entry key they move from so a duplicate "ended" from two pages or a
  double click is a no-op, not a double skip), writes, returns `{ watermark }`
  (`currentTxId(tx)`, as saved-themes does).
- `POST /api/jukebox/playback/player` — the playing page reports `{pageId, device,
  playing, seconds}` (on play / pause / song change / seek — events, not a timer);
  a remote page sets `playing` (remote pause / resume).
- Web: the page-global store is replaced by `useLive(jukeboxPlayback)`; the
  transport's moves call the endpoints. A move that must start sound
  (`playList`, `jump`, `playNext` on an empty queue) awaits the push
  (`useAwaitResourceWrite`) before `music.play()`, so the old song never blips.
  Not optimistic: `useOptimisticResource` is per-component overlay state, and
  the queue is read by many surfaces; the server is local, round trips are ms.
- The Autoplay Mix's picks stay the active player's (YouTube's playlist);
  only `mix.seed` is shared.

### One page makes sound

- The page whose `JukeboxPlayer` plays reports itself `active`. Any other page
  that plays the Jukebox locally while the server names another active page
  that plays → it pauses (last starter wins; `changedBy` keeps a page from
  reacting to its own write).
- The active page follows a remote `playing` change (changedBy ≠ itself):
  `music.pause()` / `music.resume()`. Queue moves need nothing — the active
  player just renders the new current entry.
- Same-browser tabs keep `music/background`'s BroadcastChannel claim as well
  (it covers every source, not only the Jukebox).
- `pagehide` releases (`sendBeacon`, playing → false). A crashed / slept page
  stays "playing" until another page plays: the server has no presence signal.
  If the live socket's close is observable server-side, clear `active` there
  instead; otherwise file the gap as a follow-up.

### UI

- Player bar on a page that is not the active one: same song, queue and
  controls (they write the shared state), plus "Playing on <device>" and a
  **Play here** button (starts locally at `position.seconds` + elapsed if
  playing — the YouTube player's start offset).
- Music panel: the Jukebox source's title/availability read the shared value,
  so the panel and the app agree on every device.
- `saved-queue.ts` (localStorage) is deleted — the server row is the last queue.
  The "shuffle the library on an empty queue" path moves to a `play-list` op.

## Critical files

- `plugins/apps/plugins/jukebox/plugins/player/core/internal/queue.ts` (+ op union, by-key jump, `from` guards; tests in `queue.test.ts`)
- `…/player/core/` — `jukeboxPlayback` liveValue, endpoints, schemas
- `…/player/server/` — tables, serveValue, handlers, barrel wiring
- `…/player/web/internal/{store,transport,music,public}.ts`, `saved-queue.ts` (removed)
- `…/player/web/components/{jukebox-player,player-bar,queue-panel}.tsx`

Reuse: `liveValue`/`serveValue` (network/live), `defineEndpoint`/`implement`/
`useEndpointMutation` (infra/endpoints), `useAwaitResourceWrite`
(live/optimistic-mutation), `currentTxId` (as in saved-themes' store),
`parsedJson` (database/sql-column), `cappedList` (packages/list-bound).

## Verification

- `./equin test` on the queue reducer (new op/guard cases) and a server handler test
  over the db test fixture (ops, `from` no-op, window).
- Build; two tabs of the worktree build: play in tab A → tab B's bar shows the same
  song and "Playing on …"; Next in B moves A; Pause in B pauses A; Play here in B
  moves sound to B and A pauses; reload B → still in sync. Music panel agrees.
- `./equin check` green.
