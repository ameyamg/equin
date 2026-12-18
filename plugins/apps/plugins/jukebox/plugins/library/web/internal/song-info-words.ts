// The words a song's info card says about times and verdicts — pure, so tested.

import type { EmbedStatus } from "@plugins/integrations/plugins/youtube/core";

const DAY_MS = 864e5;

/** Whole calendar days (local) from `at` to `now`. */
function calendarDaysBetween(at: Date, now: Date): number {
  const a = Date.UTC(at.getFullYear(), at.getMonth(), at.getDate());
  const b = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((b - a) / DAY_MS);
}

/**
 * How long ago `at` was, in words a person reads at a glance: "today",
 * "yesterday" (calendar days, local), "12 days ago", "3 months ago", "a year
 * ago", "8 years ago".
 */
export function agoInWords(at: Date, now: Date): string {
  const days = calendarDaysBetween(at, now);
  if (days < 1) return "today";
  if (days === 1) return "yesterday";
  if (days < 45) return `${days} days ago`;
  const months = Math.round(days / 30);
  if (months < 12) return `${months} months ago`;
  const years = Math.max(1, Math.round(days / 365));
  return years === 1 ? "a year ago" : `${years} years ago`;
}

/** What the player's verdict on a video says (its refusal's meaning). */
export function playerWords(status: EmbedStatus | null): string {
  switch (status) {
    case "gone":
      return "video not found";
    case "not-embeddable":
      return "embedding off";
    case "ok":
      return "plays";
    case null:
      return "says nothing about the video";
  }
}

/** What oEmbed's verdict on a video says. */
export function oembedWords(status: EmbedStatus | null): string {
  switch (status) {
    case "ok":
      return "found";
    case "gone":
      return "not found";
    case "not-embeddable":
      return "embedding off";
    case null:
      return "says nothing about the video";
  }
}

/** "1 play", "3 plays". */
export function plural(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

/** A link without its scheme and `www.`, as the card shows it. */
export function bareLink(url: string): string {
  return url.replace(/^https?:\/\/(www\.)?/, "");
}
