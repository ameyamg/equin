// Exports the Toki Pona course from main's database into the demo's
// `data/flashcards/toki-pona.json` (story's `demoFlashcards` reads it): the
// deck's section tree in order (title, example, notes) and each section's
// cards as payloads in their order, in the deck's fields (`{ word, english }`).
// Not the cards' sitelen sitelen pictures: the demo's course shows sitelen pona
// only (the user's decision).
// Re-run when the course changes on main, then build: a new snapshot ships.
//
// Usage: ./equin run plugins/apps/plugins/website/plugins/demos/plugins/workspace/scripts/export-toki-pona.ts [database]
//   database: the database to read (default the main namespace's).

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { libpqEnvSync } from "@plugins/database/core";
import { LEGACY_IDS } from "@plugins/framework/plugins/product-name/core";
import { pgClientBin } from "@plugins/database/plugins/client-tools/server";
import {
  sitelenPonaType,
  sitelenSitelenType,
  TOKI_PONA_DECK,
  tokiPonaTextType,
} from "@plugins/apps/plugins/flashcards/plugins/toki-pona/core";
import { GENERIC_FIELD_TYPES } from "@plugins/apps/plugins/flashcards/plugins/field-types/core";
import {
  compileDeck,
  type DeckDocument,
  type DeckDocumentSection,
} from "@plugins/apps/plugins/flashcards/plugins/decks/core";

const DECK = "Toki Pona";
const database = process.argv[2] ?? LEGACY_IDS.mainNamespace;

const SQL = `
with d as (select id from flashcards_decks where name = '${DECK}')
select json_build_object(
  'nodes', (select coalesce(json_agg(json_build_object(
      'id', n.id, 'parent', n.parent_id, 'title', n.title,
      'example', n.example, 'notes', n.notes) order by n.rank collate "C"), '[]')
    from flashcards_nodes n where n.deck_id = (select id from d)),
  'placements', (select coalesce(json_agg(json_build_object(
      'node', p.node_id, 'card', p.card_id) order by p.rank collate "C"), '[]')
    from flashcards_placements p where p.deck_id = (select id from d)),
  'cards', (select coalesce(json_agg(json_build_object(
      'id', c.id, 'payload', c.payload)), '[]')
    from flashcards_cards c where c.deck_id = (select id from d))
)`;

interface Row {
  nodes: {
    id: string;
    parent: string | null;
    title: string;
    example: string | null;
    notes: string | null;
  }[];
  placements: { node: string; card: string }[];
  cards: { id: string; payload: unknown }[];
}

const psql = await pgClientBin("psql");
const out = spawnSync(
  psql,
  ["-X", "-At", "-v", "ON_ERROR_STOP=1", "-d", database, "-c", SQL],
  {
    env: { ...process.env, ...libpqEnvSync("durable") },
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  },
);
if (out.status !== 0)
  throw new Error(`psql failed (${out.status}): ${out.stderr}`);
const row = JSON.parse(out.stdout) as Row;
if (row.nodes.length === 0)
  throw new Error(`no deck "${DECK}" in database ${database}`);

/**
 * A card in the deck's fields. A database not yet migrated from card kinds
 * (main, until the fields change lands there) holds `{ toki, meanings }`:
 * read as `{ word, english }`, the data migration's own rename.
 */
const inFields = (payload: unknown): unknown => {
  if (typeof payload !== "object" || payload === null || !("toki" in payload))
    return payload;
  const { toki, meanings, ...rest } = payload as Record<string, unknown>;
  return { ...rest, word: toki, english: meanings };
};
for (const c of row.cards) c.payload = inFields(c.payload);
const cards = new Map(row.cards.map((c) => [c.id, c]));
const TYPES = [
  ...GENERIC_FIELD_TYPES,
  tokiPonaTextType,
  sitelenPonaType,
  sitelenSitelenType,
];
const model = compileDeck(TOKI_PONA_DECK, (id) =>
  TYPES.find((t) => t.id === id),
);
for (const c of row.cards) {
  const checked = model.checkCard(c.payload);
  if (!checked.ok)
    throw new Error(`card ${c.id}: ${checked.problems.join("; ")}`);
}

const section = (id: string): DeckDocumentSection => {
  const n = row.nodes.find((x) => x.id === id)!;
  const children = row.nodes.filter((x) => x.parent === id);
  const placed = row.placements
    .filter((p) => p.node === id)
    .map((p) => cards.get(p.card)!.payload);
  return {
    title: n.title,
    ...(n.example === null ? {} : { example: n.example }),
    ...(n.notes === null ? {} : { notes: n.notes }),
    ...(children.length === 0
      ? {}
      : { sections: children.map((c) => section(c.id)) }),
    ...(placed.length === 0 ? {} : { cards: placed }),
  };
};
const document: DeckDocument = {
  sections: row.nodes
    .filter((n) => n.parent === null)
    .map((n) => section(n.id)),
};

const file = join(
  import.meta.dir,
  "..",
  "data",
  "flashcards",
  "toki-pona.json",
);
writeFileSync(file, JSON.stringify({ document }) + "\n");
console.log(
  `wrote ${file}: ${row.nodes.length} sections, ${row.cards.length} cards, ${row.placements.length} placements`,
);
