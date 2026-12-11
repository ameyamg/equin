/**
 * The id of YouTube's Mix for a video — the endless playlist youtube.com
 * continues with after it (its "autoplay"): `RD` + the video id. Index 0 of
 * the Mix is the seed video itself, so a caller that just played the seed
 * starts the Mix at index 1.
 */
export function youtubeMixList(videoId: string): string {
  return `RD${videoId}`;
}
