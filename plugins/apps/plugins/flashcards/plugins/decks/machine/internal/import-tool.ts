import { isAbsolute } from "node:path";
import { z } from "zod";
import { Mcp } from "@plugins/infra/plugins/mcp/server";
import { readFile, stat } from "@plugins/packages/plugins/timed-fs/core";
import { DeckDocumentSchema } from "../../core";
import { describeDiff, importDeck } from "../../server";

/** The largest deck document read (a 3,000-card deck with 240 figures is ~5 MB). */
const DOCUMENT_BYTES_MAX = 16 * 1024 * 1024;

/**
 * How deep a document may nest, objects and arrays counted: far past any real
 * section tree, and well short of what the recursive schema check can walk.
 */
const DOCUMENT_NESTING_MAX = 64;

/** How deep `value` nests (0 for a scalar), walked without recursion. */
function nesting(value: unknown): number {
  let deepest = 0;
  const stack: [unknown, number][] = [[value, 0]];
  while (stack.length > 0) {
    const [v, d] = stack.pop()!;
    if (typeof v !== "object" || v === null) continue;
    deepest = Math.max(deepest, d + 1);
    if (deepest > DOCUMENT_NESTING_MAX) return deepest;
    for (const child of Object.values(v)) stack.push([child, d + 1]);
  }
  return deepest;
}

const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });

/**
 * `flashcards_import_deck`: a whole deck from a JSON file on this computer —
 * the path for a deck too large to write through `flashcards_write_deck`'s
 * ops. Desktop-only: it reads the agent's file; the deck is written on the
 * instance the call reaches, like every deck tool.
 */
export const importDeckTool = Mcp.tool({
  name: "flashcards_import_deck",
  description: `Make a Flashcards deck exactly the content of a deck document — a JSON file on this computer — in ONE transaction and one history version (restorable). For a whole deck or a big change: thousands of cards go through one call, never through \`flashcards_write_deck\` ops.

The file (\`file\`: an absolute path) is \`{ "sections": [Section, …] }\`, Section = \`{ "title", "example"?, "notes"?, "sections"?: [Section, …], "cards"?: [payload, …] }\` — the section tree in order, each section's cards as payloads of the deck's card kind (\`flashcards_write_deck\` lists each kind's payload). A card in two sections is written in both, with the same payload.

Importing again keeps progress: a section is matched by its title path (sibling titles must differ), a card by its kind's identity (a question & answer card: its \`key\`, else its question) — a matched card keeps its id and the user's memory of it, its payload replaced. Whatever the document no longer holds is REMOVED (a removed card's memory with it); the answer counts what was added, changed, removed and kept. Any refused payload refuses the whole import, naming the section and card: then nothing is written. \`create: { kind }\` creates the deck \`deck\` names.`,
  inputSchema: {
    deck: z.string().min(1),
    create: z
      .object({ kind: z.string().min(1) })
      .optional()
      .describe("Create the deck `deck` names, of this card kind."),
    file: z
      .string()
      .min(1)
      .describe("Absolute path of the deck document (JSON)."),
  },
  async handler(input) {
    if (!isAbsolute(input.file))
      return text(
        `Refused — \`file\` must be an absolute path (got ${input.file}).`,
      );
    const size = (await stat(input.file)).size;
    if (size > DOCUMENT_BYTES_MAX)
      return text(
        `Refused — ${input.file} is ${size} bytes; a deck document is at most ${DOCUMENT_BYTES_MAX}.`,
      );
    const raw = new TextDecoder().decode(await readFile(input.file));
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch (err) {
      if (err instanceof SyntaxError)
        return text(`Refused — ${input.file} is not JSON: ${err.message}`);
      throw err;
    }
    const depth = nesting(json);
    if (depth > DOCUMENT_NESTING_MAX)
      return text(
        `Refused — ${input.file} nests ${depth} levels deep; a deck document nests at most ${DOCUMENT_NESTING_MAX} (sections inside sections, then a card's own fields).`,
      );
    const doc = DeckDocumentSchema.safeParse(json);
    if (!doc.success)
      return text(
        `Refused — not a deck document:\n${doc.error.issues
          .slice(0, 20)
          .map((i) => `- ${i.path.join(".") || "(root)"}: ${i.message}`)
          .join("\n")}`,
      );
    const out = await importDeck({
      deck: input.deck,
      ...(input.create === undefined ? {} : { create: input.create }),
      document: doc.data,
      by: "flashcards_import_deck",
    });
    if (out.kind === "refused")
      return text(
        `Refused — nothing was written:\n${out.problems.map((p) => `- ${p}`).join("\n")}`,
      );
    return text(
      `Deck "${out.name}" ${out.deckId}: ${describeDiff(out.diff, out.created)}. It now holds ${out.sections} sections and ${out.cards} cards; ${out.kept} of them were in the deck before and kept their progress.`,
    );
  },
});
