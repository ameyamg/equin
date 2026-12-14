import { z } from "zod";
import { cappedList } from "@plugins/packages/plugins/list-bound/core";

/** The most blocks one reply holds. */
export const REPLY_BLOCKS_MAX = 12;
/** The most bullets, or rows, one block holds. */
export const REPLY_ITEMS_MAX = 10;

const Words = z.string().min(1).max(2000);

const ParagraphSchema = z.object({
  type: z.literal("paragraph"),
  /** Prose; `**bold**` and `*italic*` are drawn. */
  text: Words,
});
const BulletsSchema = z.object({
  type: z.literal("bullets"),
  items: cappedList(Words, { max: REPLY_ITEMS_MAX }).min(1),
});
const LinesSchema = z.object({
  type: z.literal("lines"),
  /** Rows the deck draws (its `ask.lines` type's `FieldTypeParts.AskLine`). */
  lines: cappedList(
    z.object({ text: z.string().min(1).max(300), gloss: z.string().max(300) }),
    { max: REPLY_ITEMS_MAX },
  ).min(1),
});

export const ReplyBlockSchema = z.discriminatedUnion("type", [
  ParagraphSchema,
  BulletsSchema,
  LinesSchema,
]);
export type ReplyBlock = z.infer<typeof ReplyBlockSchema>;

/** An agent's reply, as stored and drawn: paragraphs, bullets and the kind's rows. */
export const AskReplySchema = z.object({
  blocks: cappedList(ReplyBlockSchema, { max: REPLY_BLOCKS_MAX }).min(1),
});
export type AskReply = z.infer<typeof AskReplySchema>;

/**
 * What the model is made to answer: the reply's schema, without `lines`
 * when the card's kind draws none (`CardAsk.lines` null) — so a reply
 * never holds a row nobody draws.
 */
export function replySchemaFor(lines: boolean) {
  const block = lines
    ? ReplyBlockSchema
    : z.discriminatedUnion("type", [ParagraphSchema, BulletsSchema]);
  return z.object({
    blocks: cappedList(block, { max: REPLY_BLOCKS_MAX }).min(1),
  });
}

/** A run of prose with its emphasis: plain, `**bold**` or `*italic*`. */
export type InlineRun = {
  readonly text: string;
  readonly mark: "plain" | "bold" | "italic";
};

/**
 * A reply's prose split into its emphasis runs: `**bold**` and `*italic*`,
 * nothing else (no links, no code). An unclosed mark stays plain text.
 */
export function inlineRuns(text: string): InlineRun[] {
  const out: InlineRun[] = [];
  const re = /\*\*([^*]+)\*\*|\*([^*]+)\*/g;
  let at = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > at)
      out.push({ text: text.slice(at, m.index), mark: "plain" });
    if (m[1] !== undefined) out.push({ text: m[1], mark: "bold" });
    else out.push({ text: m[2]!, mark: "italic" });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at), mark: "plain" });
  return out;
}

/** A reply as plain words — what the agent is shown of its own earlier replies. */
export function replyText(reply: AskReply): string {
  return reply.blocks
    .map((b) =>
      b.type === "paragraph"
        ? b.text
        : b.type === "bullets"
          ? b.items.map((i) => `- ${i}`).join("\n")
          : b.lines.map((l) => `${l.text} — ${l.gloss}`).join("\n"),
    )
    .join("\n\n");
}
