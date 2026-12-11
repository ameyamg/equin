import { youtubeVideoId } from "@plugins/integrations/plugins/youtube/core";
import { parseUrl } from "@plugins/packages/plugins/floor-compat/core";

/**
 * Where a song's link plays: `youtube` for any YouTube video link (its id is
 * the song's `youtubeId`), else the site's name — the host's registrable
 * label (`soundcloud.com` → `soundcloud`, `open.spotify.com` → `spotify`,
 * `artist.bandcamp.com` → `bandcamp`). Null for a string that is no URL.
 */
export function songSourceOf(url: string): {
  source: string;
  youtubeId: string | null;
} | null {
  const youtubeId = youtubeVideoId(url);
  if (youtubeId !== null) return { source: "youtube", youtubeId };
  const parsed = parseUrl(url);
  if (parsed === null) return null;
  const labels = parsed.hostname.split(".").filter((l) => l !== "");
  if (labels.length === 0) return null;
  const site = labels.length >= 2 ? labels[labels.length - 2] : labels[0];
  return { source: site ?? labels[0] ?? "web", youtubeId: null };
}
