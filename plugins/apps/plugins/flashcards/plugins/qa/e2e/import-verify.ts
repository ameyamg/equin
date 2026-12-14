// flashcards_import_deck end to end, at the size of a real deck: a generated
// 3-level, 2,990-card question & answer document (figures on some cards) is
// imported into the deck "e2e import" through the MCP endpoint of this
// build, then an edited copy (10 answers changed, 5 cards gone, 5 new), then
// the first again — asserting what each import says it changed and kept, so
// a re-import keeps every unchanged card (its id, so its memory). Removing
// cards is refused until the call states their exact count (`removeCards`),
// and an empty document never empties the deck by accident. A document with
// one scripted figure is refused whole. Last, a small made-up
// interview-flashcards/v2 file is imported as is (its source format), and
// again: nothing changed.
//
// The script deletes its decks ("e2e import", "e2e interview") and their
// history from the build's database before and after the run.
//
//   ./equin run plugins/apps/plugins/flashcards/plugins/qa/e2e/import-verify.ts
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  onBeforeFinish,
  openDeployDb,
  report,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";
import { callTool as callToolAs } from "./mcp";

export const e2e = {
  kind: "test",
  target: "build",
  writes: true,
  run: "auto",
} satisfies E2eScript;

const r = report("flashcards import: a 2,990-card deck, re-imported");
const DECK = "e2e import";
const INTERVIEW_DECK = "e2e interview";
const CONVERSATION = "e2e-flashcards-import";
const dir = mkdtempSync(join(tmpdir(), "fc-import-"));

const FIGURE = `<svg width="120" height="60" viewBox="0 0 120 60"><path d="M10 50 110 10" stroke="var(--accent)" stroke-width="2"/><text x="60" y="58" text-anchor="middle" class="k">slope</text></svg>`;

interface Payload {
  key: string;
  question: string;
  answer: string | string[];
  figure?: { svg: string; alt: string };
  explanation?: string;
}

/** 10 domains × 13 areas × 5 topics (790 sections) holding 2,990 cards (4 or 5 each), every 12th with a figure. */
function documentA(): { sections: unknown[] } {
  let n = 0;
  let topic = 0;
  const card = (): Payload => {
    n++;
    return {
      key: `c${n}`,
      question: `Question ${n}: why does it work?`,
      answer:
        n % 2 === 0
          ? `Because <b>${n}</b> &lt; ${n + 1}`
          : [`first ${n}`, `second ${n}`],
      ...(n % 12 === 0 ? { figure: { svg: FIGURE, alt: "a line" } } : {}),
      explanation: `In plain words, ${n}.`,
    };
  };
  return {
    sections: Array.from({ length: 10 }, (_, d) => ({
      title: `Domain ${d + 1}`,
      sections: Array.from({ length: 13 }, (_, a) => ({
        title: `Area ${a + 1}`,
        sections: Array.from({ length: 5 }, (_, s) => ({
          title: `Topic ${s + 1}`,
          cards: Array.from({ length: topic++ < 390 ? 5 : 4 }, card),
        })),
      })),
    })),
  };
}

type Doc = ReturnType<typeof documentA>;
type Section = { title: string; sections?: Section[]; cards?: Payload[] };

/** Every card of a document, in order. */
function cardsOf(doc: Doc): Payload[] {
  const out: Payload[] = [];
  const walk = (s: Section) => {
    out.push(...(s.cards ?? []));
    for (const c of s.sections ?? []) walk(c);
  };
  for (const s of doc.sections as Section[]) walk(s);
  return out;
}

/** A: 10 answers changed, 5 cards removed, 5 new cards added. */
function documentB(): Doc {
  const doc = documentA();
  const cards = cardsOf(doc);
  for (const c of cards.slice(0, 10)) c.answer = `changed ${c.key}`;
  const firstTopic = (doc.sections[0] as Section).sections![0]!.sections![0]!;
  firstTopic.cards = [
    ...firstTopic.cards!,
    ...Array.from({ length: 5 }, (_, i) => ({
      key: `new${i}`,
      question: `New question ${i}?`,
      answer: "new",
    })),
  ];
  // The last card of each of the last area's 5 topics is gone.
  for (const t of (doc.sections[9] as Section).sections![12]!.sections!)
    t.cards = t.cards!.slice(0, -1);
  return doc;
}

function write(name: string, doc: unknown): string {
  const path = join(dir, name);
  writeFileSync(path, JSON.stringify(doc));
  return path;
}

const callTool = (name: string, args: unknown) =>
  callToolAs(CONVERSATION, name, args);

// The decks are this script's own: deleted (their rows cascade) with their
// history before the run — a killed run's leftovers — and after it.
const db = openDeployDb();
async function dropDecks(): Promise<void> {
  const decks = await db.query<{ id: string }>(
    "delete from flashcards_decks where name = any($1) returning id",
    [[DECK, INTERVIEW_DECK]],
  );
  await db.query(
    "delete from entity_versions where source_id = 'flashcards-deck' and entity_id = any($1)",
    [decks.map((d) => d.id)],
  );
}
await dropDecks();
onBeforeFinish(async () => {
  await dropDecks();
  await db.close();
});

const fileA = write("a.json", documentA());
const fileB = write("b.json", documentB());

const t0 = performance.now();
const first = await callTool("flashcards_import_deck", {
  deck: DECK,
  file: fileA,
  create: { template: "question-answer" },
});
r.note(`import A (${Math.round(performance.now() - t0)} ms): ${first}`);
r.ok("A imported whole", first.includes("790 sections and 2990 cards"), first);

const unstated = await callTool("flashcards_import_deck", {
  deck: DECK,
  file: fileB,
});
r.ok(
  "B removes 5 cards: refused until the call says so, naming them",
  unstated.startsWith("Refused — nothing was written") &&
    unstated.includes("removes 5 of the deck's 2990 cards") &&
    unstated.includes("removeCards: 5"),
  unstated,
);

const empty = await callTool("flashcards_import_deck", {
  deck: DECK,
  file: write("empty.json", { sections: [] }),
});
r.ok(
  "an empty document is refused: it would remove every card",
  empty.startsWith("Refused — nothing was written") &&
    empty.includes("removes 2990 of the deck's 2990 cards"),
  empty,
);

const t1 = performance.now();
const second = await callTool("flashcards_import_deck", {
  deck: DECK,
  file: fileB,
  removeCards: 5,
});
r.note(`import B (${Math.round(performance.now() - t1)} ms): ${second}`);
r.ok(
  "B keeps every card it still holds and says what changed",
  second.includes("5 cards added, 10 cards changed, 5 cards removed") &&
    second.includes("2985 of them were in the deck before"),
  second,
);

const third = await callTool("flashcards_import_deck", {
  deck: DECK,
  file: fileA,
  removeCards: 5,
});
r.ok(
  "A again brings the 5 back as new cards and keeps the rest",
  third.includes("5 cards added, 10 cards changed, 5 cards removed") &&
    third.includes("2985 of them were in the deck before"),
  third,
);
const same = await callTool("flashcards_import_deck", {
  deck: DECK,
  file: fileA,
});
r.ok(
  "the same document again changes nothing",
  same.includes("nothing changed"),
  same,
);

const bad = documentA();
cardsOf(bad)[3]!.figure = { svg: `<svg onload="alert(1)"></svg>`, alt: "x" };
const refused = await callTool("flashcards_import_deck", {
  deck: DECK,
  file: write("bad.json", bad),
});
r.ok(
  "a scripted figure refuses the whole import",
  refused.startsWith("Refused — nothing was written") &&
    refused.includes("onload"),
  refused,
);

// An interview-flashcards/v2 file, imported as is: the app converts it.
const interviewCard = (id: string, path: string[]) => ({
  id,
  domain: "ml",
  path,
  term: id,
  kind: "concept",
  difficulty: 1,
  front: `What is ${id}?`,
  answer: [`<b>${id}</b>`, "made up"],
  explanation: "Plain words.",
  details: "Notes.",
  related: [],
  tags: ["e2e"],
});
const interviewFile = write("interview.json", {
  format: "interview-flashcards/v2",
  generated: "2026-01-01",
  domains: [
    {
      id: "ml",
      title: "ML",
      cardCount: 3,
      children: [
        { title: "Basics", cardCount: 2, cardIds: ["ml/a", "ml/b"] },
        { title: "Deep", cardCount: 1, cardIds: ["ml/c"] },
      ],
    },
  ],
  cards: [
    interviewCard("ml/a", ["Basics"]),
    interviewCard("ml/b", ["Basics"]),
    interviewCard("ml/c", ["Deep"]),
  ],
});
const interview = await callTool("flashcards_import_deck", {
  deck: INTERVIEW_DECK,
  file: interviewFile,
  create: { template: "question-answer" },
});
r.ok(
  "an interview-flashcards/v2 file imports as is",
  interview.includes("3 sections and 3 cards"),
  interview,
);
const interviewAgain = await callTool("flashcards_import_deck", {
  deck: INTERVIEW_DECK,
  file: interviewFile,
});
r.ok(
  "the same interview file again changes nothing",
  interviewAgain.includes("nothing changed") &&
    interviewAgain.includes("3 of them were in the deck before"),
  interviewAgain,
);

await r.finish();
