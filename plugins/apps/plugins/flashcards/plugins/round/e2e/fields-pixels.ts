// Pixel-perfect before / after for the card-kinds → deck-fields refactor
// (research/2026-12-11-apps-flashcards-generic-card-fields.md, "Pixel-perfect
// before / after"): the same scenes, shot on this worktree's build before the
// refactor and again after it, must differ by 0 pixels.
//
//   ./equin run plugins/apps/plugins/flashcards/plugins/round/e2e/fields-pixels.ts --out <dir>
//   ./equin run plugins/apps/plugins/flashcards/plugins/round/e2e/fields-pixels.ts --compare <dir>
//
// `--out` captures every scene into `<dir>/<scene>-<light|dark>.png`.
// `--compare` captures again into a fresh temp dir and diffs each scene
// against `<dir>` (diffImages, threshold 0: any change counts); it prints the
// differing pixel count per scene, writes `<scene>-diff.png` and
// `<scene>-side-by-side.png` beside the new capture for every scene that
// differs, and fails when any scene differs or is missing.
//
// It ran on both sides of the refactor, so its scenes touch only DB rows
// (SQL), URLs and stable DOM selectors — never field code:
//   - Cards are named by their ids, which the refactor kept (main's "Toki
//     Pona" and "Interview" decks, forked into this worktree's DB, plus the
//     two decks seeded here).
//   - No SQL that runs on every pass names a payload key or a derived key: it
//     resets rounds / answers / memory / ask threads, writes the decks'
//     settings (picked sections, show / recall faces, round size, last mode)
//     and inserts rounds and ask messages.
//   - The two seeded decks ("ML interview · pixels", "Portuguese · pixels")
//     are inserted ONLY WHEN MISSING, with fixed ids, as question & answer
//     decks (qa's QA_DECK fields). A database that holds them already (the
//     baseline's, converted by the fields migration) is left as it is.
//     The ML deck's cards are the prototype's own sample cards
//     (proto-1796941087-qzib19's index.html, as qa/e2e/ml-sample.ts reads
//     them), in a deck of their own so ml-sample.ts never rewrites them.
//   - Every scene runs in a fresh browser context, after the data it reads is
//     reset to the same rows; rounds have fixed ids, items, seed (1) and
//     direction; nothing on screen depends on the time of the run (no
//     memory before a scene — rests of a new card are fixed —, no earlier ask
//     thread, whose fold says "Nd ago").
//   - What the refactor may rename is a constant at the top: the exhibit's
//     path (EXHIBIT_PATH).
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "playwright";
import {
  agentFetch,
  arg,
  diffImages,
  heatmapText,
  openDeployDb,
  pathUrl,
  report,
  usage,
  withBrowser,
  type Harness,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";
import { waitForScreenReady } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/plugins/page-ready/core";
import { prototypesDir } from "@plugins/apps/plugins/prototypes/data-dirs";
import { QA_DECK } from "@plugins/apps/plugins/flashcards/plugins/qa/core";

export const e2e = {
  kind: "tool",
  target: "build",
  writes: true,
  run: {
    manual: ["stateful", "arguments"],
    why: "Wipes rounds, memory and ask threads of the worktree's Toki Pona, Interview and its two pixel decks, and needs --out or --compare.",
  },
} satisfies E2eScript;

/** The Toki Pona faces exhibit; its id may be renamed by the refactor. */
const EXHIBIT_PATH = "/debug/exhibit/flashcards-toki-pona/faces";

const VIEWPORT = { width: 1280, height: 900 };
const SCHEMES = ["light", "dark"] as const;
/** Where the mouse rests before a shot, away from every control. */
const MOUSE_PARK = { x: 1279, y: 450 };

const outDir = arg("out");
const compareDir = arg("compare");
if ((outDir === undefined) === (compareDir === undefined))
  usage("fields-pixels.ts (--out <dir> | --compare <baseline dir>)");

const r = report("flashcards fields pixels");
const db = openDeployDb();

// ── The decks ─────────────────────────────────────────────────────────────

const TP_NAME = "Toki Pona";
const INTERVIEW_NAME = "Interview";
const ML_DECK = "fcdeck-1000000000-pxml";
const ML_NAME = "ML interview · pixels";
const PT_DECK = "fcdeck-1000000000-pxpt";
const PT_NAME = "Portuguese · pixels";

/** Main's Toki Pona cards (ids kept by the refactor). */
const TP = {
  jo: "fccard-1796956422-02vux9",
  seli: "fccard-1796956422-0nqe06",
  moku: "fccard-1796956422-2qzdap",
  pona: "fccard-1796956422-xey13v",
  tomoTawa: "fccard-1796956473-wmbqrk",
  lojeLaso: "fccard-1796956566-g2enbj",
  janLisaQuestion: "fccard-1796956440-unpd3s",
  kanata: "fccard-1796956602-c4dryy",
};
/** "The 40 most common", the section TP's rounds draw from. */
const TP_PICKED = ["fcnode-1796956422-y9nzjf"];
/** Main's Interview cards: figures on the answer, explanation, details. */
const IV = {
  svd: "fccard-1796965383-76amww",
  condition: "fccard-1796965383-znk87n",
  outer: "fccard-1796965383-zrtx6v",
};

const mlCard = (n: number) =>
  `fccard-1000000000-pxml${String(n).padStart(2, "0")}`;
const mlNode = (n: number) =>
  `fcnode-1000000000-pxmn${String(n).padStart(2, "0")}`;
const ptCard = (n: number) =>
  `fccard-1000000000-pxpt${String(n).padStart(2, "0")}`;
const ptNode = (n: number) =>
  `fcnode-1000000000-pxpn${String(n).padStart(2, "0")}`;

async function deckIdByName(name: string): Promise<string> {
  const rows = await db.query<{ id: string }>(
    "select id from flashcards_decks where name = $1",
    [name],
  );
  if (rows.length !== 1)
    throw new Error(
      `expected one deck named "${name}" in this worktree's DB (a fork of main), found ${rows.length}`,
    );
  return rows[0]!.id;
}

async function assertCards(deckId: string, ids: string[]): Promise<void> {
  const rows = await db.query<{ id: string }>(
    "select id from flashcards_cards where deck_id = $1 and id = any($2::text[])",
    [deckId, ids],
  );
  const found = new Set(rows.map((x) => x.id));
  const missing = ids.filter((id) => !found.has(id));
  if (missing.length > 0)
    throw new Error(`deck ${deckId} lacks the cards ${missing.join(", ")}`);
}

// Seeding the two pixel decks — question & answer decks, only when missing.

interface MockCard {
  label: string;
  q: string;
  a: string | string[];
  fig?: string;
}

/** The prototype's ten ML cards and figures (qa/e2e/ml-sample.ts reads them the same way). */
function mockMlCards(): { cards: MockCard[]; figures: Record<string, string> } {
  const html = readFileSync(
    join(prototypesDir.path, "proto-1796941087-qzib19", "index.html"),
    "utf8",
  );
  const from = html.indexOf("const axes =");
  const to = html.indexOf("\nconst FACES");
  if (from < 0 || to < from)
    throw new Error(
      "the prototype's script moved: no `const axes` … `const FACES` span",
    );
  const read = new Function(
    `${html.slice(from, to)}\nreturn { figures: FIG, cards: POOL.ml };`,
  ) as () => { cards: MockCard[]; figures: Record<string, string> };
  return read();
}

interface SeedNode {
  id: string;
  parent: string | null;
  title: string;
  rank: string;
  cards: string[];
}

async function insertDeck(deck: {
  id: string;
  name: string;
  createdAt: string;
  nodes: SeedNode[];
  cards: { id: string; payload: unknown }[];
}): Promise<void> {
  // The fields the cards write, in the deck's order (what the app's writes keep).
  const written = new Set(
    deck.cards.flatMap((c) => Object.keys(c.payload as object)),
  );
  const filled = QA_DECK.fields
    .map((f) => f.id)
    .filter((id) => written.has(id));
  await db.query("begin");
  try {
    await db.query(
      `insert into flashcards_decks
         (id, name, fields, filled_fields, picked_node_ids, show_faces, recall_faces, round_size, last_mode, created_at)
       values ($1, $2, $3, $4, '[]', '["question"]', '["answer"]', 10, 'mix', $5)`,
      [
        deck.id,
        deck.name,
        JSON.stringify(QA_DECK),
        JSON.stringify(filled),
        deck.createdAt,
      ],
    );
    for (const n of deck.nodes)
      await db.query(
        `insert into flashcards_nodes (id, deck_id, parent_id, title, rank) values ($1, $2, $3, $4, $5)`,
        [n.id, deck.id, n.parent, n.title, n.rank],
      );
    for (const c of deck.cards)
      await db.query(
        `insert into flashcards_cards (id, deck_id, payload, derived, origin, created_at)
         values ($1, $2, $3, null, 'authored', $4)`,
        [c.id, deck.id, JSON.stringify(c.payload), deck.createdAt],
      );
    for (const n of deck.nodes)
      for (const [i, cardId] of n.cards.entries())
        await db.query(
          `insert into flashcards_placements (card_id, node_id, deck_id, rank) values ($1, $2, $3, $4)`,
          [cardId, n.id, deck.id, `a${i}`],
        );
    await db.query("commit");
  } catch (err) {
    await db.query("rollback");
    throw err;
  }
}

async function exists(deckId: string): Promise<boolean> {
  const rows = await db.query("select 1 from flashcards_decks where id = $1", [
    deckId,
  ]);
  return rows.length > 0;
}

async function seedMlDeck(): Promise<void> {
  if (await exists(ML_DECK)) return;
  const { cards, figures } = mockMlCards();
  if (cards.length !== 10)
    throw new Error(`the mock holds ${cards.length} ML cards, not 10`);
  const payloads = cards.map((c, i) => ({
    id: mlCard(i + 1),
    payload: {
      key: `ml-${i + 1}`,
      question: c.q,
      answer: c.a,
      ...(c.fig === undefined
        ? {}
        : {
            figure: {
              svg: figures[c.fig]!.replace(/\s*\n\s*/g, " "),
              alt: c.label,
            },
          }),
      explanation: `${c.label}, in plain words.`,
      details: `${c.label}: the expert's notes.`,
      related: [c.label],
    },
  }));
  // The mock's tree (as ml-sample.ts imports it).
  const c = (...at: number[]) => at.map((i) => mlCard(i + 1));
  const nodes: SeedNode[] = [
    {
      id: mlNode(1),
      parent: null,
      title: "Classical ML",
      rank: "a0",
      cards: [],
    },
    {
      id: mlNode(2),
      parent: mlNode(1),
      title: "Fundamentals",
      rank: "a0",
      cards: c(0, 1, 2),
    },
    {
      id: mlNode(3),
      parent: mlNode(1),
      title: "Metrics",
      rank: "a1",
      cards: c(3),
    },
    {
      id: mlNode(4),
      parent: mlNode(1),
      title: "Trees & ensembles",
      rank: "a2",
      cards: c(7),
    },
    {
      id: mlNode(5),
      parent: null,
      title: "Deep learning",
      rank: "a1",
      cards: [],
    },
    {
      id: mlNode(6),
      parent: mlNode(5),
      title: "Optimisation",
      rank: "a0",
      cards: c(5, 6),
    },
    {
      id: mlNode(7),
      parent: mlNode(5),
      title: "Regularisation",
      rank: "a1",
      cards: c(4),
    },
    {
      id: mlNode(8),
      parent: mlNode(5),
      title: "Architectures",
      rank: "a2",
      cards: c(9),
    },
    { id: mlNode(9), parent: null, title: "ML systems", rank: "a2", cards: [] },
    {
      id: mlNode(10),
      parent: mlNode(9),
      title: "Data & features",
      rank: "a0",
      cards: c(8),
    },
  ];
  await insertDeck({
    id: ML_DECK,
    name: ML_NAME,
    createdAt: "2026-12-11T20:00:00.000Z",
    nodes,
    cards: payloads,
  });
  r.note(`seeded "${ML_NAME}" (${payloads.length} cards)`);
}

const TRAM_SVG =
  '<svg width="260" height="150" viewBox="0 0 260 150">' +
  '<path d="M10 140H250" stroke="var(--line)" stroke-width="1.5"/>' +
  '<path d="M130 20V4M112 4H148" stroke="var(--ink)" stroke-width="2"/>' +
  '<rect x="30" y="20" width="200" height="100" rx="14" fill="color-mix(in srgb, var(--accent) 22%, transparent)" stroke="var(--ink)" stroke-width="2"/>' +
  '<rect x="50" y="38" width="40" height="34" rx="4" fill="var(--surface)" stroke="var(--muted)" stroke-width="1.5"/>' +
  '<rect x="110" y="38" width="40" height="34" rx="4" fill="var(--surface)" stroke="var(--muted)" stroke-width="1.5"/>' +
  '<rect x="170" y="38" width="40" height="34" rx="4" fill="var(--surface)" stroke="var(--muted)" stroke-width="1.5"/>' +
  '<circle cx="70" cy="128" r="10" fill="var(--ink)"/><circle cx="190" cy="128" r="10" fill="var(--ink)"/>' +
  '<text x="130" y="104" text-anchor="middle" class="k">28</text>' +
  '<text x="250" y="16" text-anchor="end" class="a">elétrico</text>' +
  "</svg>";

async function seedPtDeck(): Promise<void> {
  if (await exists(PT_DECK)) return;
  const cards = [
    {
      key: "pt-1",
      question: "How do you say “good morning” in European Portuguese?",
      answer: "<b>Bom dia</b>",
      explanation:
        "Said until lunch; after it, “boa tarde”, and after dark “boa noite”. In Lisbon you say it on walking into a shop or a café.",
      details: "Dia is masculine, hence bom and not boa.",
      related: ["boa tarde", "boa noite"],
    },
    {
      key: "pt-2",
      question: "“Obrigado” or “obrigada”?",
      answer: [
        "<b>Obrigado</b> when a man says it",
        "<b>Obrigada</b> when a woman says it",
      ],
      explanation:
        "It agrees with whoever is speaking, not with the listener: it literally means “obliged”.",
    },
    {
      key: "pt-3",
      question: "How do you ask for the bill?",
      answer: "<b>A conta, por favor.</b>",
      explanation:
        "Waiters in Lisbon rarely bring the bill unasked: catch their eye and say it, or sign a scribble in the air.",
      details:
        "Also heard: “Pode trazer a conta?” (could you bring the bill?).",
    },
    {
      key: "pt-4",
      question: "Which tram climbs from Baixa up to the castle?",
      answer: "<b>The 28</b> (o elétrico 28)",
      "question-figure": {
        svg: TRAM_SVG,
        alt: "A Lisbon tram seen from the side, the number 28 on its flank",
      },
      explanation:
        "The yellow tram 28 winds through Graça, Alfama and Baixa; it passes below the Castelo de São Jorge.",
    },
  ];
  const nodes: SeedNode[] = [
    {
      id: ptNode(1),
      parent: null,
      title: "Lisbon basics",
      rank: "a0",
      cards: [],
    },
    {
      id: ptNode(2),
      parent: ptNode(1),
      title: "Greetings",
      rank: "a0",
      cards: [ptCard(1), ptCard(2)],
    },
    {
      id: ptNode(3),
      parent: ptNode(1),
      title: "Out and about",
      rank: "a1",
      cards: [ptCard(3), ptCard(4)],
    },
  ];
  await insertDeck({
    id: PT_DECK,
    name: PT_NAME,
    createdAt: "2026-12-11T20:00:01.000Z",
    nodes,
    cards: cards.map((payload, i) => ({ id: ptCard(i + 1), payload })),
  });
  r.note(`seeded "${PT_NAME}" (${cards.length} cards)`);
}

// ── Per-scene reset ───────────────────────────────────────────────────────

interface RoundSeed {
  id: string;
  deck: string;
  show: string[];
  recall: string[];
  items: string[];
}

/** One ask thread on a round's first card (turn 0), every message done. */
interface AskSeed {
  round: string;
  thread: { question: string; reply: unknown }[];
}

async function resetAll(): Promise<void> {
  const d = decks;
  const ids = [d.tp, d.iv, ML_DECK, PT_DECK];
  await db.query(
    "delete from flashcards_ask_messages where deck_id = any($1::text[])",
    [ids],
  );
  await db.query(
    "delete from flashcards_answers where round_id in (select id from flashcards_rounds where deck_id = any($1::text[]))",
    [ids],
  );
  await db.query(
    "delete from flashcards_rounds where deck_id = any($1::text[])",
    [ids],
  );
  await db.query(
    "delete from flashcards_memory where deck_id = any($1::text[])",
    [ids],
  );
  await db.query(
    "delete from flashcards_generations where deck_id = any($1::text[])",
    [ids],
  );
  const settings = async (
    id: string,
    picked: string[] | null,
    show: string[],
    recall: string[],
    mode: string,
  ) =>
    db.query(
      `update flashcards_decks set
         picked_node_ids = coalesce($2::jsonb, picked_node_ids),
         show_faces = $3::jsonb, recall_faces = $4::jsonb,
         round_size = 10, last_mode = $5
       where id = $1`,
      [
        id,
        picked === null ? null : JSON.stringify(picked),
        JSON.stringify(show),
        JSON.stringify(recall),
        mode,
      ],
    );
  await settings(d.tp, TP_PICKED, ["sitelen-pona", "word"], ["english"], "mix");
  // Interview keeps the sections main has picked (its fork's).
  await settings(d.iv, null, ["question"], ["answer"], "mix");
  await settings(
    ML_DECK,
    [mlNode(2), mlNode(3), mlNode(6), mlNode(7)],
    ["question"],
    ["answer"],
    "new",
  );
  await settings(
    PT_DECK,
    [ptNode(2), ptNode(3)],
    ["question"],
    ["answer"],
    "mix",
  );
}

async function insertRound(seed: RoundSeed): Promise<void> {
  await db.query(
    `insert into flashcards_rounds
       (id, deck_id, mode, show_faces, recall_faces, direction, seed, items, started_at, finished_at)
     values ($1, $2, 'mix', $3, $4, $5, 1, $6, '2026-01-01T12:00:00Z', null)`,
    [
      seed.id,
      seed.deck,
      JSON.stringify(seed.show),
      JSON.stringify(seed.recall),
      `${seed.show.join(",")}>${seed.recall.join(",")}`,
      JSON.stringify(seed.items),
    ],
  );
}

async function insertAsk(round: RoundSeed, ask: AskSeed): Promise<void> {
  let pos = 0;
  for (const { question, reply } of ask.thread) {
    for (const m of [
      { role: "user", text: question, reply: null, last: { kind: "new" } },
      { role: "agent", text: null, reply, last: null },
    ]) {
      await db.query(
        `insert into flashcards_ask_messages
           (id, deck_id, card_id, round_id, turn, pos, role, state, text, reply, last_answer, created_at)
         values ($1, $2, $3, $4, 0, $5, $6, 'done', $7, $8, $9, $10)`,
        [
          `fcask-1000000000-${round.id.slice(-6)}${pos}`,
          round.deck,
          round.items[0],
          round.id,
          pos,
          m.role,
          m.text,
          m.reply === null ? null : JSON.stringify(m.reply),
          m.last === null ? null : JSON.stringify(m.last),
          new Date(Date.UTC(2026, 0, 1, 12, 0, pos)),
        ],
      );
      pos += 1;
    }
  }
}

// The forked decks, by name, read before the scenes name them.
const decks = {
  tp: await deckIdByName(TP_NAME),
  iv: await deckIdByName(INTERVIEW_NAME),
};

// ── Scenes ────────────────────────────────────────────────────────────────

type Step = "question" | "revealed" | "explain" | "details" | "ask";

interface Scene {
  name: string;
  /** The rows the scene reads, written after the reset. */
  round?: RoundSeed;
  ask?: AskSeed;
  /** A taller window, for a scene whose subject is taller than VIEWPORT. */
  viewport?: { width: number; height: number };
  run: (page: Page) => Promise<Buffer>;
}

const round =
  (
    id: string,
    deck: () => string,
    show: string[],
    recall: string[],
    items: string[],
  ) =>
  (): RoundSeed => ({
    id: `fcround-1000000000-${id}`,
    deck: deck(),
    show,
    recall,
    items,
  });

const tp = () => decks.tp;
const iv = () => decks.iv;
const ml = () => ML_DECK;
const pt = () => PT_DECK;

const ROUNDS = {
  tpSitelenPona: round(
    "pxtpsp",
    tp,
    ["sitelen-pona"],
    ["english"],
    [TP.janLisaQuestion, TP.jo, TP.seli],
  ),
  tpSitelenSitelen: round(
    "pxtpss",
    tp,
    ["sitelen-sitelen"],
    ["word"],
    [TP.lojeLaso, TP.jo, TP.seli],
  ),
  tpEnglish: round(
    "pxtpen",
    tp,
    ["english"],
    ["word"],
    [TP.jo, TP.seli, TP.moku],
  ),
  // The deck's default direction (two shown faces): card 0 asks word → english.
  tpDefault: round(
    "pxtpdf",
    tp,
    ["sitelen-pona", "word"],
    ["english"],
    [TP.kanata, TP.jo, TP.seli],
  ),
  tpDone: round(
    "pxtpdn",
    tp,
    ["sitelen-pona", "word"],
    ["english"],
    [TP.jo, TP.seli, TP.moku, TP.pona, TP.tomoTawa],
  ),
  tpAsk: round(
    "pxtpak",
    tp,
    ["sitelen-pona"],
    ["english"],
    [TP.jo, TP.seli, TP.moku],
  ),
  ivFigure: round(
    "pxivfg",
    iv,
    ["question"],
    ["answer"],
    [IV.svd, IV.condition, IV.outer],
  ),
  ivAsk: round("pxivak", iv, ["question"], ["answer"], [IV.condition, IV.svd]),
  mlFigure: round(
    "pxmlfg",
    ml,
    ["question"],
    ["answer"],
    [mlCard(1), mlCard(2), mlCard(3)],
  ),
  ptQuestionFigure: round(
    "pxptqf",
    pt,
    ["question"],
    ["answer"],
    [ptCard(4), ptCard(1), ptCard(2)],
  ),
  ptExplain: round(
    "pxptex",
    pt,
    ["question"],
    ["answer"],
    [ptCard(1), ptCard(2), ptCard(3)],
  ),
};

async function settle(page: Page): Promise<void> {
  const ready = await waitForScreenReady(page);
  if (ready.kind !== "ready")
    throw new Error(`${page.url()}: the screen never painted`);
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.mouse.move(MOUSE_PARK.x, MOUSE_PARK.y);
  await page.evaluate(async () => {
    const frames = () =>
      new Promise((res) =>
        requestAnimationFrame(() => requestAnimationFrame(() => res(true))),
      );
    // Every finite animation and transition (a deck card opening, a hover
    // fading out, a view transition) run to its end, then two frames — until
    // a pass starts none, so one that an ending one triggers is waited too.
    // An endless one (a spinner) never ends: it is the shot's
    // `animations: "disabled"` that stills it.
    for (;;) {
      await frames();
      const running = document
        .getAnimations()
        .filter(
          (a) =>
            a.playState === "running" &&
            a.effect?.getComputedTiming().endTime !== Infinity,
        );
      if (running.length === 0) return;
      await Promise.all(
        running.map((a) =>
          a.finished.then(
            () => undefined,
            // A cancelled animation (its element gone) is done too.
            (err: unknown) => {
              if (err instanceof DOMException && err.name === "AbortError")
                return;
              throw err;
            },
          ),
        ),
      );
    }
  });
}

/** The most captures `shot` takes waiting for two in a row to agree. */
const SHOT_TRIES = 10;

/**
 * The page as it rests: captures (two frames apart) until two in a row are
 * byte-identical, so a paint still settling once every animation has ended
 * (text re-rastered as a layer that animated is flattened) is never the one
 * kept. Throws when the page never holds still.
 */
async function shot(page: Page): Promise<Buffer> {
  const capture = () =>
    page.screenshot({ animations: "disabled", caret: "hide", scale: "css" });
  let last = await capture();
  for (let i = 1; i < SHOT_TRIES; i++) {
    await page.evaluate(
      () =>
        new Promise((res) =>
          requestAnimationFrame(() => requestAnimationFrame(() => res(true))),
        ),
    );
    const next = await capture();
    if (next.equals(last)) return next;
    last = next;
  }
  throw new Error(
    `${page.url()}: no two captures in ${SHOT_TRIES} agreed — the page never rests`,
  );
}

/**
 * Every page is opened as a chromeless embed (`?embed=1`): no app rail, tab
 * bar or floating action bar — whose health dot changes colour with the
 * machine's state, not with the app.
 */
async function open(page: Page, path: string, marker: string): Promise<void> {
  await page.goto(pathUrl(`${path}?embed=1`), {
    waitUntil: "domcontentloaded",
  });
  await page
    .locator(marker)
    .first()
    .waitFor({ state: "visible", timeout: 60_000 });
}

function homeScene(name: string, deckName: string | null): Scene {
  return {
    name,
    run: async (page) => {
      await open(page, "/flashcards", `.fc-deck[data-name="${PT_NAME}"]`);
      await settle(page);
      if (deckName !== null) {
        const deck = page.locator(`.fc-deck[data-name="${deckName}"]`);
        await deck.locator(".fc-deck-info").click();
        await deck.locator(".fc-deck-body").waitFor({ state: "visible" });
        await settle(page);
      }
      return shot(page);
    },
  };
}

function roundScene(
  name: string,
  seed: () => RoundSeed,
  step: Step,
  ask?: AskSeed["thread"],
): Scene {
  const s = seed();
  return {
    name,
    round: s,
    ...(ask === undefined ? {} : { ask: { round: s.id, thread: ask } }),
    run: async (page) => {
      await open(
        page,
        `/flashcards/round/${s.id}`,
        '.fc-card, [data-answer="show"]',
      );
      await page.locator('[data-answer="show"]').waitFor({ state: "visible" });
      await settle(page);
      if (step !== "question") {
        await page.locator('[data-answer="show"]').click();
        await page
          .locator(".fc-card[data-revealed]")
          .waitFor({ state: "visible" });
        if (step === "explain" || step === "details") {
          const fold = page.getByRole("button", {
            name: step === "explain" ? "Explain" : "Details",
            exact: true,
          });
          await fold.click();
          await page
            .locator('[aria-expanded="true"]')
            .first()
            .waitFor({ state: "visible" });
        }
        if (step === "ask") {
          await page.locator(".fc-ask-btn").click();
          await page.locator(".fc-ask-msgs").waitFor({ state: "visible" });
        }
        await settle(page);
      }
      return shot(page);
    },
  };
}

/** The deck's 5-card round played to its end: Good, Again, Good, Good, Again, then Good until done. */
function finishScene(): Scene {
  const s = ROUNDS.tpDone();
  return {
    name: "round-finish-toki-pona",
    round: s,
    run: async (page) => {
      await open(page, `/flashcards/round/${s.id}`, '[data-answer="show"]');
      await settle(page);
      const plan = ["right", "wrong", "right", "right", "wrong"];
      for (let i = 0; i < 20; i++) {
        if (await page.locator(".fc-done").isVisible()) break;
        await page.locator('[data-answer="show"]').click();
        await page
          .locator('[data-answer="right"]')
          .waitFor({ state: "visible" });
        await page.locator(`[data-answer="${plan[i] ?? "right"}"]`).click();
        await page
          .locator('[data-answer="show"], .fc-done')
          .first()
          .waitFor({ state: "visible" });
      }
      await page.locator(".fc-done").waitFor({ state: "visible" });
      await settle(page);
      return shot(page);
    },
  };
}

const exhibitScene: Scene = {
  name: "exhibit-toki-pona-faces",
  // The frames are taller than the round's window, and only what is on
  // screen is painted.
  viewport: { width: 1280, height: 3200 },
  run: async (page) => {
    await open(page, EXHIBIT_PATH, "[data-exhibit-frames]");
    await settle(page);
    // An app exhibit loads its component lazily: wait for the frames to stop growing.
    let last = -1;
    for (let i = 0; i < 40; i++) {
      const h =
        (await page.locator("[data-exhibit-frames]").boundingBox())?.height ??
        0;
      if (h === last && h > 100) break;
      last = h;
      await page.waitForTimeout(500);
    }
    await settle(page);
    return page
      .locator("[data-exhibit-frames]")
      .screenshot({ animations: "disabled", caret: "hide", scale: "css" });
  },
};

const P = (text: string) => ({ type: "paragraph", text });
const TP_THREAD = [
  {
    question: "Use it in a sentence",
    reply: {
      blocks: [
        P("Two, with words you already know:"),
        {
          type: "lines",
          lines: [
            { text: "mi jo e kili", gloss: "I have fruit." },
            { text: "sina jo e tomo", gloss: "You have a house." },
          ],
        },
      ],
    },
  },
  {
    question: "Other meanings?",
    reply: {
      blocks: [
        P("*jo* covers having in every sense:"),
        {
          type: "bullets",
          items: [
            "**to own**: mi jo e ilo",
            "**to carry**: ona li jo e poki",
            "**to contain**: poki li jo e telo",
          ],
        },
      ],
    },
  },
];
const IV_THREAD = [
  {
    question: "Why does a big κ slow gradient descent?",
    reply: {
      blocks: [
        P(
          "The step size is bounded by the **steepest** direction, so the **flattest** one barely moves.",
        ),
        {
          type: "bullets",
          items: [
            "steps ≤ 2 / λ_max",
            "progress along λ_min ∝ λ_min / λ_max",
            "so iterations grow like **κ**",
          ],
        },
      ],
    },
  },
];

const SCENES: Scene[] = [
  homeScene("home", null),
  homeScene("home-open-toki-pona", TP_NAME),
  homeScene("home-open-interview", INTERVIEW_NAME),
  homeScene("home-open-ml", ML_NAME),
  homeScene("home-open-portuguese", PT_NAME),
  roundScene("tp-sitelen-pona-question", ROUNDS.tpSitelenPona, "question"),
  roundScene("tp-sitelen-pona-revealed", ROUNDS.tpSitelenPona, "revealed"),
  roundScene(
    "tp-sitelen-sitelen-question",
    ROUNDS.tpSitelenSitelen,
    "question",
  ),
  roundScene(
    "tp-sitelen-sitelen-revealed",
    ROUNDS.tpSitelenSitelen,
    "revealed",
  ),
  roundScene("tp-english-question", ROUNDS.tpEnglish, "question"),
  roundScene("tp-english-revealed", ROUNDS.tpEnglish, "revealed"),
  roundScene("tp-default-question", ROUNDS.tpDefault, "question"),
  roundScene("tp-default-revealed", ROUNDS.tpDefault, "revealed"),
  roundScene("tp-ask", ROUNDS.tpAsk, "ask", TP_THREAD),
  finishScene(),
  roundScene("iv-figure-question", ROUNDS.ivFigure, "question"),
  roundScene("iv-figure-revealed", ROUNDS.ivFigure, "revealed"),
  roundScene("iv-figure-explain", ROUNDS.ivFigure, "explain"),
  roundScene("iv-figure-details", ROUNDS.ivFigure, "details"),
  roundScene("iv-ask", ROUNDS.ivAsk, "ask", IV_THREAD),
  roundScene("ml-figure-revealed", ROUNDS.mlFigure, "revealed"),
  roundScene("ml-figure-details", ROUNDS.mlFigure, "details"),
  roundScene(
    "pt-question-figure-question",
    ROUNDS.ptQuestionFigure,
    "question",
  ),
  roundScene(
    "pt-question-figure-revealed",
    ROUNDS.ptQuestionFigure,
    "revealed",
  ),
  roundScene("pt-explain", ROUNDS.ptExplain, "explain"),
  exhibitScene,
];

// ── Run ───────────────────────────────────────────────────────────────────

const only = arg("scene");

/**
 * Flashcards is dark by default (`defineApp({ colorMode })`); light is the
 * user's per-app override, written here through the app's own config
 * endpoint (agent-marked: withBrowser puts the user's value back at the end).
 */
async function setScheme(scheme: (typeof SCHEMES)[number]): Promise<void> {
  const res = await agentFetch("/api/config-v2/set-field", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      storePath: "ui/theme-engine/color-mode.jsonc",
      key: "colorMode",
      value: scheme,
      scopeId: "app:flashcards",
    }),
  });
  if (!res.ok)
    throw new Error(
      `set the Flashcards scheme: ${res.status} ${await res.text()}`,
    );
}

async function capture(h: Harness, dir: string): Promise<string[]> {
  mkdirSync(dir, { recursive: true });
  const written: string[] = [];
  for (const scheme of SCHEMES) {
    await setScheme(scheme);
    for (const scene of SCENES) {
      if (only !== undefined && scene.name !== only) continue;
      await resetAll();
      if (scene.round !== undefined) await insertRound(scene.round);
      if (scene.ask !== undefined) await insertAsk(scene.round!, scene.ask);
      const session = await h.session({
        viewport: scene.viewport ?? VIEWPORT,
        colorScheme: scheme,
      });
      await session.page.emulateMedia({
        reducedMotion: "reduce",
        colorScheme: scheme,
      });
      const png = await scene.run(session.page);
      const file = `${scene.name}-${scheme}.png`;
      writeFileSync(join(dir, file), png);
      written.push(file);
      const errors = [
        ...session.captured.pageErrors,
        ...session.captured.consoleErrors,
      ];
      if (errors.length > 0)
        r.note(`${file}: page errors — ${errors.join(" | ")}`);
      await session.context.close();
      console.log(`shot  ${file}`);
    }
  }
  await resetAll();
  return written;
}

try {
  await assertCards(decks.tp, Object.values(TP));
  await assertCards(decks.iv, Object.values(IV));
  await seedMlDeck();
  await seedPtDeck();
  await assertCards(ML_DECK, [1, 2, 3].map(mlCard));
  await assertCards(PT_DECK, [1, 2, 3, 4].map(ptCard));

  await withBrowser(async (h) => {
    if (outDir !== undefined) {
      const files = await capture(h, outDir);
      writeFileSync(
        join(outDir, "manifest.json"),
        JSON.stringify({ scenes: files, viewport: VIEWPORT }, null, 2),
      );
      r.ok(`captured ${files.length} shots into ${outDir}`, files.length > 0);
      return;
    }
    const base = compareDir!;
    const now = mkdtempSync(join(tmpdir(), "fields-pixels-"));
    const files = await capture(h, now);
    const baseFiles = readdirSync(base).filter((f) => f.endsWith(".png"));
    const { page } = await h.session({ viewport: VIEWPORT });
    for (const file of files) {
      if (!baseFiles.includes(file)) {
        r.ok(`${file}: in the baseline`, false, `no ${join(base, file)}`);
        continue;
      }
      const d = await diffImages(
        page,
        readFileSync(join(base, file)),
        readFileSync(join(now, file)),
        {
          threshold: 0,
          labels: ["before", "after"],
        },
      );
      const same = d.sameSize && d.differing === 0;
      if (!same) {
        const stem = join(now, file.replace(/\.png$/, ""));
        writeFileSync(`${stem}-diff.png`, d.diffPng);
        writeFileSync(`${stem}-side-by-side.png`, d.sideBySidePng);
        console.log(heatmapText(d.grid));
      }
      r.ok(
        `${file}: ${d.differing} differing px`,
        same,
        `${d.differing}/${d.total}${d.sameSize ? "" : ` — sizes ${d.a.width}×${d.a.height} vs ${d.b.width}×${d.b.height}`}`,
      );
    }
    if (only === undefined)
      for (const f of baseFiles)
        if (!files.includes(f))
          r.ok(
            `${f}: captured again`,
            false,
            "a baseline scene no longer runs",
          );
    r.note(`new capture: ${now}`);
  });
} finally {
  await db.close();
}
await r.finish();
