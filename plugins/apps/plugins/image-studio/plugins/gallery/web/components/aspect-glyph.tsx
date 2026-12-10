import type { ReactNode } from "react";
import {
  aspectValue,
  type AspectRatio,
} from "@plugins/media/plugins/image-gen/plugins/providers/core";

/** The glyph's box (an icon's 16px grid) and the longest side of its frame. */
const BOX = 16;
const LONG = 13;

/**
 * An aspect ratio drawn as its shape: a rounded frame of the ratio's
 * proportions, its long side filling the icon box. An SVG, so a button or
 * menu item sizes it as it sizes an icon.
 */
export function AspectGlyph({ ratio }: { ratio: AspectRatio }): ReactNode {
  const r = aspectValue(ratio);
  const width = r >= 1 ? LONG : LONG * r;
  const height = r >= 1 ? LONG / r : LONG;
  return (
    <svg viewBox={`0 0 ${BOX} ${BOX}`} aria-hidden fill="none">
      <rect
        x={(BOX - width) / 2}
        y={(BOX - height) / 2}
        width={width}
        height={height}
        rx={2}
        stroke="currentColor"
        strokeWidth={1.5}
      />
    </svg>
  );
}
