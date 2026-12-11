import { z } from "zod";
import { Mcp } from "@plugins/infra/plugins/mcp/server";
import { FlashcardsServer } from "./card-kinds";
import { DeckOpSchema, OPS_MAX } from "./ops";
import { formatReadDeckAnswer, formatWriteDeckAnswer } from "../../core";
import { kindLines, READ_CARDS_MAX, readDeck, readDeckList } from "./read";
import { deckChanges, writeDeck } from "./write";

const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });

export const readDeckTool = Mcp.tool({
  name: "flashcards_read_deck",
  description: `Read the Flashcards app's decks (on the instance this conversation talks to — main for an agent on a task). Without \`deck\`: every deck, its card kind and size. With \`deck\` (its \`fcdeck-…\` id or its name): its section tree in order, each section's id, title, example and notes, and under it each card's id and one-line summary, marked with the other sections that hold it (a card sitting in several sections is ONE card). \`node\` (a section's id or title) narrows the read to that section and what is under it. Past ${READ_CARDS_MAX} cards in what is read, sections show counts only: read one section at a time.`,
  inputSchema: {
    deck: z.string().min(1).optional(),
    node: z.string().min(1).optional(),
  },
  async handler(input) {
    if (input.deck === undefined) {
      if (input.node !== undefined)
        return text(
          formatReadDeckAnswer({
            kind: "refused",
            message: "`node` needs a `deck`.",
          }),
        );
      return text(formatReadDeckAnswer(await readDeckList()));
    }
    return text(formatReadDeckAnswer(await readDeck(input.deck, input.node)));
  },
});

export const writeDeckTool = Mcp.tool({
  name: "flashcards_write_deck",
  description: `Create or edit a Flashcards deck: its sections (a tree: groups, lessons, topics) and its cards. \`deck\` is the deck's \`fcdeck-…\` id or name; with \`create: { kind }\` it is the name of a new deck of that card kind. \`ops\` apply in order, in ONE transaction: if any op or payload is refused, nothing is written and the answer says which (op index) and why. Every write is recorded as a version of the deck's history, which the user can restore.

Ops (\`op\` field):
- \`add_node\` { title, parent?, example?, notes?, after?|before?, ref? } — a section, last among its siblings unless placed. \`ref\` ("$colors") names it for later ops of this call.
- \`edit_node\` { node, title?, example?, notes? } (null clears example / notes) · \`move_node\` { node, parent?, after?|before? } · \`delete_node\` { node, delete_orphan_cards? } (refused while it has sub-sections, or when it would leave cards in no section unless delete_orphan_cards).
- \`add_card\` { payload, nodes: [section, …], origin?, ref? } — ONE new card, in every section listed (at the end of each). A card whose identity the deck already holds (Toki Pona: the same text) is refused: place the existing card instead.
- \`place_card\` { card, node, after?|before? } — put an existing card in another section too (or move it within one). \`unplace_card\` { card, node } — take it out of one section (refused if it would be in none).
- \`edit_card\` { card, payload } — its whole new payload; the card keeps its id and the user's memory of it. \`delete_card\` { card } — gone, with its memory.
- \`rename_deck\` { name }.

A section is named by its \`fcnode-…\` id, a \`$ref\` of this call, or its title when unique; a card by its \`fccard-…\` id, a \`$ref\`, or its identity (Toki Pona: its text, e.g. "loje"). Read the deck first (\`flashcards_read_deck\`) to see ids. The answer gives each \`$ref\`'s id.`,
  liveDescription: async () => {
    const kinds = FlashcardsServer.CardKind.getContributions().map(
      (k) => k.kind,
    );
    if (kinds.length === 0) return "Card kinds here: none.";
    return ["Card kinds here:", ...kindLines(kinds)].join("\n");
  },
  inputSchema: {
    deck: z.string().min(1),
    create: z
      .object({ kind: z.string().min(1) })
      .optional()
      .describe("Create the deck `deck` names, of this card kind."),
    ops: z.array(DeckOpSchema).max(OPS_MAX),
  },
  async handler(input) {
    const out = await writeDeck(input);
    return text(
      formatWriteDeckAnswer(
        out.kind === "refused"
          ? out
          : {
              kind: "written",
              name: out.name,
              deckId: out.deckId,
              changes: deckChanges(out.diff, out.created),
              refs: Object.entries(out.refs),
            },
      ),
    );
  },
});
