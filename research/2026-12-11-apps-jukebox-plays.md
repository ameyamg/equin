# Jukebox — plays log, play stats, listening views

## Context

Asked by the user (task-1796993956-s4b9n7): a song keeps no listening
history — the "3875d ago" on a row is when it was saved. They picked: last
played + play count as list fields, skip tracking, and three views (Most
played / Not played in a while / Never played).

## Design

### What counts

The player tracks the queue entry playing (library songs only; YouTube Mix
picks are not songs and are not counted). Heard time accumulates only while
the video is strictly playing (`onStateChange("playing")` … any other state).

- **play** — heard for `min(30 s, duration / 2)`, or the video ended. Recorded
  the moment the threshold is crossed (one timer armed to the remaining time
  while playing — no polling), so closing the page later loses nothing.
- **skip** — the entry is left (next, jump, a new list, previous) after it
  started playing but before it counted as a play.
- A refused video (onError) records nothing.

### Storage (library-core)

- `jukebox_listens` (glob table, migrated): `id` identity, `song_id` →
  `jukebox_songs.id` ON DELETE CASCADE, `kind` (`play` | `skip`), `at`
  timestamptz default now. Index `(song_id)`.
- `POST /api/jukebox/songs/:id/listens { kind }` → appends a row
  (`recordListen` endpoint, `useRecordListen` hook).
- `jukebox_song_listens` rollup (`defineRollup`, non-glob file like
  `video-saves.ts`, `fed: true`): per song `plays`, `skips`,
  `last_played_at` (max `at` of plays).

### Songs window

`jukeboxSongs` gains `playCount`, `skipCount` (nullable int — null = never),
`lastPlayedAt` (nullable date), joined from the rollup (a `LookupJoin` like
`savesJoin`). `playCount` and `lastPlayedAt` are sortable.

### Views

Three new saved views (`SAVED_VIEW_IDS`, sidebar-listed, playable):

- `most` — Most played: `playCount > 0`, sorted plays desc.
- `stale` — Not played in a while: last played more than 30 days ago.
- `never` — Never played: `lastPlayedAt` empty.

Each gets its own DataView surface + authored config (sort per view). The
default list views of all songs / tag / artist show `lastPlayedAt` and
`playCount` on each row.

## Files

- `library-core/server/internal/tables.ts` (listens table),
  `server/internal/song-listens.ts` (rollup), `resources.ts` (join),
  `handlers.ts` + `server/index.ts`.
- `library-core/core/internal/{endpoints,resources,saved-views}.ts`,
  `web/internal/hooks.ts`.
- `player/web/internal/listen-tracker.ts` (new), `jukebox-player.tsx`.
- `library/web/internal/{song-view,saved-views}.tsx`, config jsonc files.

## Verification

- `saved-views.test.ts` extended; listen-tracker pure logic unit-tested.
- Build; play a song > 30 s → row shows "Last played just now · 1"; skip
  one → skipCount 1; the three sidebar views list the right songs.
