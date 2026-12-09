import type { GenerationSettings } from "@plugins/media/plugins/image-gen/plugins/providers/core";

/** A USD amount as the Studio shows it: cents, or tenths of a cent below 10¢. */
export function formatUsd(usd: number): string {
  return usd < 0.1 ? `$${usd.toFixed(3)}` : `$${usd.toFixed(2)}`;
}

/** A run's length, as "12s" or "1m 04s". */
export function formatDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
}

const SIZE_WORDS: Record<GenerationSettings["size"], string> = {
  square: "Square",
  landscape: "Landscape",
  portrait: "Portrait",
};

/** A size preset in words ("Landscape"). */
export function sizeWord(size: GenerationSettings["size"]): string {
  return SIZE_WORDS[size];
}

/** A quality in words ("Medium"), or `null` for a model with none. */
export function qualityWord(
  quality: GenerationSettings["quality"],
): string | null {
  return quality === null
    ? null
    : quality.charAt(0).toUpperCase() + quality.slice(1);
}
