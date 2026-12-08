import { z } from "zod";

/**
 * The MIME type of an emoji reaction's part (Gmail's email reactions,
 * developers.google.com/workspace/gmail/reactions): a reaction is a reply to
 * the message it reacts to — `In-Reply-To` names it — whose
 * `multipart/alternative` holds this part beside a text/plain and a
 * text/html fallback ("X reacted via Gmail") for clients that do not know it.
 */
export const REACTION_MIME_TYPE = "text/vnd.google.email-reaction+json";

/** An emoji reaction a message carries. */
export type MessageReaction = { emoji: string };

const ReactionPartSchema = z.object({
  version: z.literal(1),
  emoji: z.string().min(1).max(32),
});

/** Whether a part of this MIME type (parameters ignored, any case) is a reaction. */
export function isReactionPart(mimeType: string): boolean {
  return mimeType.split(";")[0]!.trim().toLowerCase() === REACTION_MIME_TYPE;
}

/**
 * The reaction a reaction part's text says, or null when it is not one we
 * read (not JSON, another version, no emoji) — the message is then shown as
 * the plain message its fallback bodies are, and the part as a file.
 */
export function parseReactionPart(text: string): MessageReaction | null {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (err) {
    if (err instanceof SyntaxError) return null;
    throw err;
  }
  const parsed = ReactionPartSchema.safeParse(json);
  return parsed.success ? { emoji: parsed.data.emoji } : null;
}
