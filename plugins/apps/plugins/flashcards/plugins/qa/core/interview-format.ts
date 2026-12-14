import { z } from "zod";
import {
  CARDS_PER_DECK_MAX,
  NODES_PER_DECK_MAX,
  PLACEMENTS_PER_DECK_MAX,
  type DeckDocumentSection,
  type DeckSourceFormat,
  type SourceConversion,
} from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { cappedList } from "@plugins/packages/plugins/list-bound/core";
import { QA_DECK } from "./deck";

/** The `"format"` field of the files this reads. */
export const INTERVIEW_FORMAT_ID = "interview-flashcards/v2";

/** The most levels a card's `path` names (area, sub-area). */
const PATH_MAX = 8;
/** At most this many problems are named; the rest are counted. */
const PROBLEMS_SHOWN = 30;

interface TreeNode {
  title: string;
  cardCount?: number | undefined;
  cardIds?: string[] | undefined;
  children?: TreeNode[] | undefined;
}

const TreeNodeSchema: z.ZodType<TreeNode> = z.lazy(() =>
  z.object({
    title: z.string(),
    cardCount: z.number().int().min(0).optional(),
    cardIds: cappedList(z.string().min(1), {
      max: PLACEMENTS_PER_DECK_MAX,
    }).optional(),
    children: cappedList(TreeNodeSchema, {
      max: NODES_PER_DECK_MAX,
    }).optional(),
  }),
);

/**
 * A card of the file. Only its shape is read here: what each field may hold
 * (the answer's marks, the figure's allow-list) is the kind's own payload
 * check, run on every card the import writes.
 */
const FileCardSchema = z.object({
  id: z.string().min(1),
  domain: z.string().min(1),
  path: cappedList(z.string(), { max: PATH_MAX }),
  front: z.string(),
  answer: z.unknown(),
  figure: z
    .object({ svg: z.string(), alt: z.string().optional() })
    .nullable()
    .optional(),
  explanation: z.string().nullable().optional(),
  details: z.string().nullable().optional(),
  term: z.string().nullable().optional(),
  related: cappedList(z.string(), { max: 1000 }).nullable().optional(),
  difficulty: z.number().nullable().optional(),
  tags: cappedList(z.string(), { max: 1000 }).nullable().optional(),
});
type FileCard = z.infer<typeof FileCardSchema>;

/**
 * An `interview-flashcards/v2` file: `domains` (each `{ id, title,
 * children }`, a node `{ title, cardCount, cardIds?, children? }`) is the
 * tree, in order; `cards` holds each card once, its `domain` and `path`
 * (area, sub-area) naming the node that lists it.
 */
const InterviewFileSchema = z.object({
  format: z.literal(INTERVIEW_FORMAT_ID),
  generated: z.string().optional(),
  description: z.string().optional(),
  domains: cappedList(
    z.object({
      id: z.string().min(1),
      title: z.string(),
      cardCount: z.number().int().min(0).optional(),
      cardIds: cappedList(z.string().min(1), {
        max: PLACEMENTS_PER_DECK_MAX,
      }).optional(),
      children: cappedList(TreeNodeSchema, {
        max: NODES_PER_DECK_MAX,
      }).optional(),
    }),
    { max: NODES_PER_DECK_MAX },
  ),
  cards: cappedList(FileCardSchema, { max: CARDS_PER_DECK_MAX }),
});

/** A field the payload leaves out when the file has nothing in it. */
const blank = (v: unknown) =>
  v === undefined ||
  v === null ||
  v === "" ||
  (Array.isArray(v) && v.length === 0);

/**
 * A card's question & answer payload: `key` is the file's card id (what a
 * re-import matches the card by, so it keeps its memory), `question` its
 * `front`; the other fields as they are, a blank one left out. The file's
 * `kind`, `domain` and `path` are not kept (the path is where it sits).
 */
export function interviewPayload(c: FileCard): Record<string, unknown> {
  const p: Record<string, unknown> = {
    key: c.id,
    question: c.front,
    answer: c.answer,
  };
  if (c.figure !== undefined && c.figure !== null)
    p["figure"] = { svg: c.figure.svg, alt: c.figure.alt ?? "" };
  for (const k of [
    "explanation",
    "details",
    "term",
    "related",
    "difficulty",
    "tags",
  ] as const)
    if (!blank(c[k])) p[k] = c[k];
  return p;
}

/**
 * The file as a deck document: one section per tree node, in the tree's
 * order, each holding the cards its `cardIds` lists. The tree and the cards
 * must agree — every card listed exactly once, at the node its `domain` and
 * `path` name; every `cardCount` the number of cards under its node — so a
 * file cut short or edited by hand is refused, never imported as a smaller
 * deck. Pure.
 */
export function interviewToDocument(file: unknown): SourceConversion {
  const parsed = InterviewFileSchema.safeParse(file);
  if (!parsed.success)
    return {
      ok: false,
      problems: parsed.error.issues
        .slice(0, PROBLEMS_SHOWN)
        .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`),
    };
  const { domains, cards } = parsed.data;
  const problems: string[] = [];
  const byId = new Map<string, FileCard>();
  for (const c of cards) {
    if (byId.has(c.id)) problems.push(`card "${c.id}" is in \`cards\` twice`);
    else byId.set(c.id, c);
  }
  const listed = new Set<string>();

  /** One node as a section (with what is under it), and how many cards it holds. */
  const section = (
    node: TreeNode,
    domainId: string,
    path: readonly string[],
  ): { section: DeckDocumentSection; count: number } => {
    const where = [domainId, ...path].join(" › ");
    const own: unknown[] = [];
    for (const id of node.cardIds ?? []) {
      const c = byId.get(id);
      if (c === undefined) {
        problems.push(`${where} lists card "${id}", which \`cards\` lacks`);
        continue;
      }
      if (listed.has(id)) problems.push(`card "${id}" is listed twice`);
      listed.add(id);
      if (c.domain !== domainId || !samePath(c.path, path))
        problems.push(
          `card "${id}" says it is in ${[c.domain, ...c.path].join(" › ")}, but ${where} lists it`,
        );
      own.push(interviewPayload(c));
    }
    let count = own.length;
    const sections: DeckDocumentSection[] = [];
    for (const child of node.children ?? []) {
      const sub = section(child, domainId, [...path, child.title]);
      sections.push(sub.section);
      count += sub.count;
    }
    if (node.cardCount !== undefined && node.cardCount !== count)
      problems.push(
        `${where} says it holds ${node.cardCount} cards; ${count} are listed under it`,
      );
    return {
      section: {
        title: node.title,
        ...(sections.length > 0 ? { sections } : {}),
        ...(own.length > 0 ? { cards: own } : {}),
      },
      count,
    };
  };

  const sections = domains.map((d) => section(d, d.id, []).section);
  for (const c of cards)
    if (!listed.has(c.id))
      problems.push(`card "${c.id}" is in no node of the tree`);
  if (problems.length > 0)
    return {
      ok: false,
      problems:
        problems.length <= PROBLEMS_SHOWN
          ? problems
          : [
              ...problems.slice(0, PROBLEMS_SHOWN),
              `… and ${problems.length - PROBLEMS_SHOWN} more`,
            ],
    };
  return { ok: true, document: { sections } };
}

const samePath = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((t, i) => t === b[i]);

/** The `interview-flashcards/v2` source format: question & answer cards. */
export const interviewFormat: DeckSourceFormat = {
  id: INTERVIEW_FORMAT_ID,
  fields: QA_DECK,
  label:
    "an interview deck: `domains` (the tree: area, sub-area, each node's `cardIds`) and `cards` (`id`, `front`, `answer`, `explanation`, `details`, `figure`…); a card's `id` is its key",
  toDocument: interviewToDocument,
};
