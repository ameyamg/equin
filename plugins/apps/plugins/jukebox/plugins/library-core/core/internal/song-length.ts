/** A song's length (ms) as a clock: `3:07`, `1:02:07`. */
export function songLengthClock(ms: number): string {
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/**
 * Where a song's length stands: `known` (read: `length` holds it), `pending`
 * (not read yet — never asked, or asked again later), `unknown` (YouTube has
 * none to give: the video was removed before it was read, is private or
 * blocked, or the song is not on YouTube). Never a guess, never 0.
 */
export const SONG_LENGTH_STATES = ["known", "pending", "unknown"] as const;
export type SongLengthState = (typeof SONG_LENGTH_STATES)[number];
