import type { ReactElement } from "react";
import { asPluginId } from "@plugins/framework/plugins/plugin-id/core";
import { FLASHCARDS_CATEGORY_ID } from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { LaunchAgentPopover } from "@plugins/primitives/plugins/launch/web";
import { Button } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";

/** What the agent is asked to do with the user's words. */
function newDeckPrompt(about: string): string {
  return [
    "Create a new Flashcards deck.",
    `What it is about, in the user's words:\n\n${about}`,
    "Use the Flashcards deck tools: `flashcards_write_deck` lists the ready-made templates and the field types — create the deck with a template when one fits, otherwise with its own fields — and write its sections and cards in the same call. For a large deck, write a deck document to a file and import it with `flashcards_import_deck`. Pick a short name for the deck. When it is written, say in one line what it holds (sections and card count).",
  ].join("\n\n");
}

/**
 * The prototype's `+ New deck` (`.add`), under the decks: a dashed button that
 * opens the standard launch-an-agent popover. The user says what the deck is
 * about; launching files a task under the Flashcards category whose agent
 * writes the deck, which then joins the list live.
 */
export function NewDeckButton(): ReactElement {
  return (
    <LaunchAgentPopover
      draftKey="flashcards:new-deck"
      trigger={
        <Button variant="dashed" className="fc-new-deck w-full">
          + New deck
        </Button>
      }
      title="New deck"
      description="Launch an agent to write a new deck: its sections and its cards."
      placeholder="A deck about…"
      textRequired
      getRequest={(userText) => ({
        prompt: newDeckPrompt(userText.trim()),
        categoryId: FLASHCARDS_CATEGORY_ID,
        title: `New deck: ${userText.trim().split("\n")[0]?.slice(0, 80)}`,
        filedFrom: asPluginId("apps.flashcards.home"),
      })}
    />
  );
}
