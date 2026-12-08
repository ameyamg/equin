import {
  splitUiContext,
  uiContextLabel,
} from "@plugins/primitives/plugins/ui-context/core";
import { readableTitle } from "@plugins/tasks/plugins/tasks-core/core";

/**
 * The title a task is filed with before (or instead of) a generated one: the
 * first line of its description that has words, clipped to 80 characters.
 * Pure, so every host files tasks the same way.
 *
 * A picked element (`<ui-context>` tag) reads as its chip does — its label —
 * never as the tag's markup, which would fill the title with a URL — set off
 * by a space, since the field draws the chip as its own word even when the
 * words typed after it touch the tag. A tag the parser refuses stays as typed,
 * the way the field draws it. Attachments read as their chips do too, and a
 * leading line of images gives way to the first line with words
 * (`readableTitle`): a prompt that is only an image is titled "Image".
 */
export function synthesiseTitleFallback(text: string): string {
  const readable = splitUiContext(text)
    .map((segment) => {
      switch (segment.kind) {
        case "text":
          return segment.text;
        case "malformed":
          return segment.raw;
        case "tag":
          return ` ${uiContextLabel(segment.meta).title} `;
      }
    })
    .join("");
  const firstLine = readableTitle(readable);
  return firstLine.length > 80 ? `${firstLine.slice(0, 77)}…` : firstLine;
}
