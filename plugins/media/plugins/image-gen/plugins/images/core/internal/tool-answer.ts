import { z } from "zod";
import { wholeList } from "@plugins/packages/plugins/list-bound/core";
import { GenerationSettingsSchema } from "@plugins/media/plugins/image-gen/plugins/providers/core";

/** The tool's name — the one spelling (the machine's tool, a profile's tool list, a transcript). */
export const GENERATE_IMAGE_TOOL = "generate_image";

/**
 * The JSON summary `generate_image` answers after its image blocks, written by
 * the tool (machine) and read back by its transcript card, from this one
 * schema so the two cannot drift.
 */
export const GenerateImageAnswerSchema = z.object({
  /** The request (`igr-…`) the call made. */
  request: z.string(),
  images: wholeList(
    z.object({
      /** The image record (`img-…`). */
      id: z.string(),
      /** Its attachment, as the route it is served at (`/api/attachments/<uuid>`). */
      attachment: z.string(),
      /** The full-size file on disk. */
      file: z.string(),
      width: z.number(),
      height: z.number(),
      revisedPrompt: z.string().optional(),
    }),
    { reason: "one call's images — at most the tool's count cap (4)" },
  ),
  /** A partial batch: the images that were not made, each with its reason. */
  notMade: wholeList(z.object({ id: z.string(), reason: z.string() }), {
    reason: "one call's failed images — at most the tool's count cap (4)",
  }).optional(),
  /** The model id (`<provider>/<model>`). */
  model: z.string(),
  settings: GenerationSettingsSchema,
  /** What the request billed; null while the provider has not said. */
  costUsd: z.number().nullable(),
  /** The month's spend after this call. */
  monthSpendUsd: z.number(),
});
export type GenerateImageAnswer = z.infer<typeof GenerateImageAnswerSchema>;

export type ReadGenerateImageAnswer =
  | { kind: "made"; answer: GenerateImageAnswer }
  /** Not a summary this schema reads (a refusal, an older answer): as is. */
  | { kind: "text"; text: string };

export function formatGenerateImageAnswer(answer: GenerateImageAnswer): string {
  return JSON.stringify(answer, null, 2);
}

/**
 * The image placeholders Claude Code writes into the transcript in place of
 * the answer's image blocks (`[Image: source: <file>]`), joined before the
 * summary's text.
 */
const IMAGE_PLACEHOLDERS = /^(?:\s*\[Image[^\]\n]*\])*\s*/;

/** `generate_image`'s answer as the transcript keeps it: its text blocks joined. */
export function readGenerateImageAnswer(text: string): ReadGenerateImageAnswer {
  const json = text.replace(IMAGE_PLACEHOLDERS, "");
  if (!json.startsWith("{")) return { kind: "text", text };
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch (err) {
    if (err instanceof SyntaxError) return { kind: "text", text };
    throw err;
  }
  const read = GenerateImageAnswerSchema.safeParse(raw);
  return read.success
    ? { kind: "made", answer: read.data }
    : { kind: "text", text };
}
