import {
  storedPrompt,
  type PromptMarkdown,
} from "@plugins/primitives/plugins/text-editor/core";
import { sentOnlyPatterns } from "./inline-registry";

/**
 * A sent turn's text as a draft again (Stop hands a turn back to the
 * composer): its words, without the tokens of every chip declared
 * `sentOnly` — the code added those to that one turn, and a draft sent
 * later must not carry them. Reads the registry at call time.
 */
export function draftFromSentTurn(text: string): PromptMarkdown {
  let draft = text;
  for (const pattern of sentOnlyPatterns()) {
    draft = draft.replace(
      new RegExp(
        pattern.source,
        pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`,
      ),
      "",
    );
  }
  return storedPrompt(draft === text ? text : draft.trimEnd());
}
