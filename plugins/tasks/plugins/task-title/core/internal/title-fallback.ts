import { readableTitle } from "@plugins/tasks/plugins/tasks-core/core";

/**
 * The title a task is filed with before (or instead of) a generated one: its
 * description as `readableTitle` reads it — the first line with words, chips
 * (picked elements, attachments) read as their labels — clipped to 80
 * characters. Pure, so every host files tasks the same way: a prompt that is
 * only an image is titled "Image".
 */
export function synthesiseTitleFallback(text: string): string {
  const firstLine = readableTitle(text);
  return firstLine.length > 80 ? `${firstLine.slice(0, 77)}…` : firstLine;
}
