/**
 * Real answers of the three deck tools, one per outcome: produced by the tools
 * themselves on a worktree build (its own copy of the decks), the file paths
 * shortened. The cards read them back through the decks core reader.
 */
import type {
  ImportDeckInput,
  ReadDeckInput,
  WriteDeckInput,
} from "../../web/components/deck-tool-views";

interface Answer {
  key: string;
  label: string;
  text: string;
  isError: boolean;
}

export type DeckToolCall = Answer &
  (
    | { tool: "read_deck"; input: ReadDeckInput }
    | { tool: "write_deck"; input: WriteDeckInput }
    | { tool: "import_deck"; input: ImportDeckInput }
  );

export const DECK_TOOL_CALLS: DeckToolCall[] = [
  {
    tool: "read_deck",
    key: "decks",
    label: "Every deck",
    input: {},
    text: '2 decks:\n- "Interview" fcdeck-1796965383-9gdiui — question-answer, 2990 cards\n- "Toki Pona" fcdeck-1796956422-0mm9rh — toki-pona, 476 cards',
    isError: false,
  },
  {
    tool: "read_deck",
    key: "deck",
    label: "A deck's tree",
    input: {
      deck: "Card check",
    },
    text: 'Deck "Card check" fcdeck-1796986537-cz1n4z — kind `toki-pona`, 2 cards, 2 sections.\n- `toki-pona` (Toki Pona) — faces: `english`, `sitelen-pona`, `sitelen-sitelen`, `word`. Payload: `{ "toki": string, "meanings": string[] }` — `toki` is a word, phrase or sentence in latin letters (lowercase; a capitalised word is a proper name, of Toki Pona letters only; a sentence may end with . ! ? :), `meanings` its English meanings, shown together (1 to 12). E.g. `{ "toki": "wile", "meanings": ["to want", "to need", "to have to", "desire"] }`, `{ "toki": "loje laso", "meanings": ["purple (reddish blue)"] }`. The sitelen sitelen picture is rendered when the card is written; a word the renderer does not know is refused.\n\n- fcnode-1796986537-f58k4y "Lesson 1" (2 cards)\n  example: mi moku.\n  notes: Colours first.\n  · fccard-1796986537-4xike1 loje — red (also in "Colours")\n  · fccard-1796986537-jgk36y laso — blue; green\n- fcnode-1796986537-s6euk2 "Colours" (1 cards)\n  · fccard-1796986537-4xike1 loje — red (also in "Lesson 1")',
    isError: false,
  },
  {
    tool: "read_deck",
    key: "no-deck",
    label: "No such deck",
    input: {
      deck: "Nope",
    },
    text: 'No deck "Nope". Call without `deck` to list them.',
    isError: false,
  },
  {
    tool: "read_deck",
    key: "refused",
    label: "node without deck",
    input: {
      node: "x",
    },
    text: "Refused: `node` needs a `deck`.",
    isError: false,
  },
  {
    tool: "write_deck",
    key: "written",
    label: "Written, with refs",
    input: {
      deck: "Card check",
      create: {
        kind: "toki-pona",
      },
      ops: [
        {
          op: "add_node",
          title: "Lesson 1",
          example: "mi moku.",
          notes: "Colours first.",
          ref: "$l1",
        },
        {
          op: "add_node",
          title: "Colours",
          ref: "$c",
        },
        {
          op: "add_card",
          payload: {
            toki: "loje",
            meanings: ["red"],
          },
          nodes: ["$l1", "$c"],
          ref: "$loje",
        },
        {
          op: "add_card",
          payload: {
            toki: "laso",
            meanings: ["blue", "green"],
          },
          nodes: ["$l1"],
        },
      ],
    },
    text: 'Deck "Card check" fcdeck-1796986537-cz1n4z: deck created, 2 sections added, 2 cards added, 3 placements added.\nRefs:\n- $l1 → fcnode-1796986537-f58k4y\n- $c → fcnode-1796986537-s6euk2\n- $loje → fccard-1796986537-4xike1',
    isError: false,
  },
  {
    tool: "write_deck",
    key: "refused",
    label: "Refused, per-op problems",
    input: {
      deck: "Card check",
      ops: [
        {
          op: "add_card",
          payload: {
            toki: "loje",
            meanings: ["red"],
          },
          nodes: ["Lesson 1"],
        },
        {
          op: "add_card",
          payload: {
            meanings: [],
          },
          nodes: ["Lesson 9"],
        },
      ],
    },
    text: "Refused — nothing was written:\n- op 1 (add_card) payload toki: Invalid input: expected string, received undefined\n- op 1 (add_card) payload meanings: at least one meaning",
    isError: false,
  },
  {
    tool: "write_deck",
    key: "nothing",
    label: "Nothing changed",
    input: {
      deck: "Card check",
      ops: [],
    },
    text: 'Deck "Card check" fcdeck-1796986537-cz1n4z: nothing changed.',
    isError: false,
  },
  {
    tool: "import_deck",
    key: "imported",
    label: "Imported",
    input: {
      deck: "Card check",
      file: "/tmp/equin-scratch/conv-example/doc.json",
      removeCards: 1,
    },
    text: 'Deck "Card check" fcdeck-1796986537-cz1n4z: 1 sections changed, 1 cards added, 1 cards changed, 1 cards removed, 1 placements added, 1 placements removed. It now holds 2 sections and 2 cards; 1 of them were in the deck before and kept their progress.',
    isError: false,
  },
  {
    tool: "import_deck",
    key: "removal",
    label: "Refused: would remove cards",
    input: {
      deck: "Card check",
      file: "/tmp/equin-scratch/conv-example/doc.json",
    },
    text: "Refused — nothing was written:\n- this import removes 1 of the deck's 2 cards, and with them the user's memory of each — restoring the deck's history brings a card back, not its memory:\n  - laso — blue; green\nIf that is meant, import again with `removeCards: 1`; else fix the document (an empty or cut-short file removes what it no longer holds).",
    isError: false,
  },
  {
    tool: "import_deck",
    key: "relative",
    label: "Refused: relative path",
    input: {
      deck: "Card check",
      file: "relative.json",
    },
    text: "Refused — nothing was written:\n- `file` must be an absolute path (got relative.json)",
    isError: false,
  },
  {
    tool: "import_deck",
    key: "error",
    label: "Error: missing file",
    input: {
      deck: "Card check",
      file: "/tmp/equin-scratch/conv-example/missing.json",
    },
    text: "ENOENT: no such file or directory, stat '/tmp/equin-scratch/conv-example/missing.json'",
    isError: true,
  },
];
