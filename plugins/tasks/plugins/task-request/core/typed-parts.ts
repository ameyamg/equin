import { splitUiContext } from "@plugins/primitives/plugins/ui-context/core";
import type { PersonWords } from "./schemas";

/**
 * The parts of a composer's text the person typed: every run of prose
 * between `<ui-context>` chips, trimmed. A chip is not typed — it carries the
 * picked element's on-page text, which may be an agent's message — so its
 * words are never the person's. A malformed tag stays: it is characters the
 * person typed.
 */
export function typedParts(text: string): PersonWords {
  return splitUiContext(text).flatMap((segment) => {
    if (segment.kind === "tag") return [];
    const part = (segment.kind === "text" ? segment.text : segment.raw).trim();
    return part === "" ? [] : [part];
  });
}
