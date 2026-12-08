import { z } from "zod";
import { readImageSize } from "@plugins/packages/plugins/image-size/core";
import type { SizePreset } from "@plugins/media/plugins/image-gen/plugins/providers/core";
import type {
  ProviderError,
  ProviderImage,
  ProviderRequest,
} from "@plugins/media/plugins/image-gen/plugins/providers/server";
import type { TokenRates } from "./models";

/**
 * The Gemini API's Interactions endpoint — Google's documented way to make and
 * edit images (aistudio.google.com/docs/image-generation, read 2026-12-08).
 * Synchronous by default: the POST answers the finished interaction.
 */
export const INTERACTIONS_URL =
  "https://generativelanguage.googleapis.com/v1beta/interactions";

/** Each preset as the aspect ratio Google takes; the pixels are the model's (`sizes`). */
const ASPECT_RATIO: Readonly<Record<SizePreset, string>> = {
  square: "1:1",
  landscape: "16:9",
  portrait: "9:16",
};

/**
 * The body of one image's interaction. The prompt first, then the references
 * in the caller's order; the previous interaction's id continues its chain
 * (Google keeps it server-side, 55 days on a paid project), so the earlier
 * turns are not sent again. `store` is Google's default, written out because
 * continuation depends on it.
 *
 * Transparent asks for a PNG on a transparent background (Nano Banana 3 only
 * — a model without `transparency` never gets here with it set: the fit check
 * refuses it first); opaque asks for a JPEG, Google's own default for it.
 */
export function interactionBody(
  request: ProviderRequest,
  previousInteractionId: string | null,
): Record<string, unknown> {
  const { model, prompt, settings, references } = request;
  return {
    model: model.key,
    input: [
      { type: "text", text: prompt },
      ...references.map((ref) => ({
        type: "image",
        mime_type: ref.mime,
        data: Buffer.from(ref.bytes).toString("base64"),
      })),
    ],
    response_format: {
      type: "image",
      aspect_ratio: ASPECT_RATIO[settings.size],
      image_size: "1K",
      ...(settings.transparent
        ? { mime_type: "image/png", background: "transparent" }
        : { mime_type: "image/jpeg" }),
    },
    ...(previousInteractionId === null
      ? {}
      : { previous_interaction_id: previousInteractionId }),
    store: true,
  };
}

/**
 * This provider's multi-turn state: the interaction an image was made in, and
 * the model that made it. Google continues a chain by its id
 * (`previous_interaction_id`); the model is kept so a chain is continued only
 * by the model that made it.
 */
const GoogleStateSchema = z.object({
  interactionId: z.string().min(1),
  model: z.string().min(1),
});
export type GoogleState = z.infer<typeof GoogleStateSchema>;

/**
 * The interaction a request continues: its `continueFrom`'s, when the same
 * model made it — another model's chain is dropped, as the contract drops
 * another provider's (the reference image carries continuity), so a switch of
 * model never depends on Google accepting a chain across models.
 */
export function previousInteractionIdOf(
  continueFrom: unknown,
  modelKey: string,
): string | null {
  if (continueFrom === null || continueFrom === undefined) return null;
  const state = GoogleStateSchema.safeParse(continueFrom);
  if (!state.success) {
    // generateImages hands this provider only state it made, and it makes
    // only GoogleState — anything else is a bug upstream.
    throw new Error(
      `the Google image provider's continueFrom must be { interactionId, model }, got ${JSON.stringify(continueFrom)}`,
    );
  }
  return state.data.model === modelKey ? state.data.interactionId : null;
}

const ModalityTokensSchema = z.array(
  z.object({ modality: z.string(), tokens: z.number() }),
);

/** `usage` of an interaction; every count optional, as Google omits zeros. */
const UsageSchema = z.object({
  total_input_tokens: z.number().optional(),
  total_output_tokens: z.number().optional(),
  total_thought_tokens: z.number().optional(),
  output_tokens_by_modality: ModalityTokensSchema.optional(),
});
type Usage = z.infer<typeof UsageSchema>;

const ContentBlockSchema = z
  .object({
    type: z.string(),
    data: z.string().optional(),
    mime_type: z.string().optional(),
    text: z.string().optional(),
  })
  .passthrough();

const InteractionSchema = z.object({
  id: z.string().min(1),
  status: z.string(),
  steps: z
    .array(
      z
        .object({
          type: z.string(),
          content: z.array(ContentBlockSchema).optional(),
        })
        .passthrough(),
    )
    .optional(),
  usage: UsageSchema.optional(),
  errors: z
    .array(
      z.object({ code: z.string().optional(), message: z.string().optional() }),
    )
    .optional(),
});

/**
 * Google's error body. The Interactions API's is `{ error: { code, message } }`
 * with `code` a snake_case string (aistudio.google.com/docs/api-errors); the
 * older Google envelope (`code` the HTTP number, `status` the canonical name)
 * is read too, since some pages still describe it.
 */
const ErrorBodySchema = z.object({
  error: z.object({
    code: z.union([z.string(), z.number()]).optional(),
    status: z.string().optional(),
    message: z.string().optional(),
    // The older envelope's reasons: an ErrorInfo's (`API_KEY_INVALID`,
    // `SERVICE_DISABLED`) and the legacy list's.
    details: z
      .array(z.object({ reason: z.string().optional() }).passthrough())
      .optional(),
    errors: z
      .array(z.object({ reason: z.string().optional() }).passthrough())
      .optional(),
  }),
});

/**
 * Google refusing the key itself — invalid, expired, revoked or reported
 * leaked — in any of the ways it says so: the reason, or its message.
 */
const KEY_REFUSED_REASONS = new Set(["API_KEY_INVALID", "API_KEY_EXPIRED"]);
const KEY_REFUSED_MESSAGE =
  /API key (?:not valid|is invalid|expired|was reported as leaked)/i;

/**
 * A quota refusal that is really "this project has no paid tier": image models
 * have no free tier, so an unbilled key's every call is refused by a free-tier
 * quota of 0 — not a rate limit that passes.
 */
const NO_PAID_TIER_MESSAGE = /free[_ ]tier|limit: 0\b/i;

/**
 * Codes for a generation blocked over its content — the prompt, a reference or
 * the image (aistudio.google.com/docs/api-errors, "generation blocked").
 */
const CONTENT_BLOCKED_CODES = new Set([
  "safety",
  "recitation",
  "language",
  "prohibited_content",
  "spii",
  "blocklist",
  "content_blocked",
  "image_safety",
  "image_prohibited_content",
  "image_recitation",
  "image_other",
]);

/** What one image's interaction came to. */
export type InteractionOutcome =
  | { ok: true; image: ProviderImage; costUsd: number | null }
  /**
   * `costUsd`: what the failed interaction billed — 0 for an error answer
   * (Google bills no refused request), its usage for an interaction that ran
   * and made no image (a safety block after generating), `null` when unknown.
   */
  | { ok: false; error: ProviderError; costUsd: number | null };

/**
 * A code (and its HTTP status, when it came as one) as the contract's error.
 * Google's guidance (api-errors): never retry 400 / 402 / 403; retry 429,
 * 408 and 5xx.
 */
export function errorOfCode(
  httpStatus: number | null,
  rawCode: string | null,
  message: string,
  reasons: readonly string[] = [],
): ProviderError {
  const code = rawCode?.toLowerCase() ?? null;
  if (code !== null && CONTENT_BLOCKED_CODES.has(code)) {
    return { kind: "content-rejected", message };
  }
  if (
    reasons.some((r) => KEY_REFUSED_REASONS.has(r)) ||
    KEY_REFUSED_MESSAGE.test(message) ||
    code === "authentication" ||
    code === "unauthenticated" ||
    httpStatus === 401
  ) {
    return { kind: "key-refused" };
  }
  if (code === "permission_denied" || httpStatus === 403) {
    // A project Google holds back (needs verification, an unpaid balance) or
    // an API turned off in it: Google's message says which. (A leaked key
    // was read above, as key-refused.)
    return {
      kind: "provider-failed",
      message: `Google refused the key's project: ${message}`,
      retryable: false,
    };
  }
  if (code === "payment_required" || httpStatus === 402) {
    return { kind: "out-of-credit" };
  }
  if (code === "failed_precondition" && /billing/i.test(message)) {
    return { kind: "out-of-credit" };
  }
  if (
    (httpStatus === 429 ||
      code === "resource_exhausted" ||
      code === "quota_exceeded") &&
    NO_PAID_TIER_MESSAGE.test(message)
  ) {
    return { kind: "out-of-credit" };
  }
  if (code === "no_image") {
    // "The model was unable to generate an image." — the same prompt may
    // succeed on a second try.
    return { kind: "provider-failed", message, retryable: true };
  }
  if (
    httpStatus === 429 ||
    httpStatus === 408 ||
    (httpStatus !== null && httpStatus >= 500) ||
    code === "rate_limit_exceeded" ||
    code === "quota_exceeded" ||
    code === "too_many_requests" ||
    code === "resource_exhausted" ||
    code === "api_error" ||
    code === "internal" ||
    code === "service_unavailable" ||
    code === "unavailable" ||
    code === "deadline_exceeded"
  ) {
    return { kind: "provider-failed", message, retryable: true };
  }
  if (httpStatus === 404 || code === "not_found") {
    // The one thing a request names that can vanish is the interaction it
    // continues (kept 55 days on a paid project; less if the project says so).
    return {
      kind: "invalid-request",
      message: `${message} (an earlier image's interaction may have expired — Google keeps them 55 days at most)`,
    };
  }
  if (httpStatus !== null && httpStatus >= 400 && httpStatus < 500) {
    return { kind: "invalid-request", message };
  }
  return { kind: "provider-failed", message, retryable: false };
}

/** The body text in a few words, for an answer that is not Google's JSON. */
function summary(text: string): string {
  const trimmed = text.trim();
  if (trimmed === "") return "no body";
  return trimmed.length > 300 ? `${trimmed.slice(0, 300)}…` : trimmed;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    return undefined;
  }
}

/**
 * What a usage cost, in USD: input at the input rate, image tokens at the
 * image rate, the rest of the output and the thinking at the text rate.
 * `total_thought_tokens` is counted apart from `total_output_tokens` (Google's
 * example: 7 in + 23 out + 49 thought = 79 total). `null` when Google reported
 * no usage.
 */
export function costOfUsage(
  usage: Usage | undefined,
  rates: TokenRates,
): number | null {
  if (usage === undefined) return null;
  const input = usage.total_input_tokens ?? 0;
  const output = usage.total_output_tokens ?? 0;
  const thought = usage.total_thought_tokens ?? 0;
  const image = (usage.output_tokens_by_modality ?? [])
    .filter((m) => m.modality === "image")
    .reduce((sum, m) => sum + m.tokens, 0);
  const text = Math.max(0, output - image) + thought;
  return (
    (input * rates.input +
      image * rates.imageOutput +
      text * rates.textAndThinkingOutput) /
    1_000_000
  );
}

/**
 * One interaction's answer (`httpStatus` and its body's text) as the image it
 * made or the contract's error. The image is the LAST image of the model's
 * output (Google's own `output_image`; the interim images of its thinking are
 * in `thought` steps, never read). Its pixels are read from its bytes, so a
 * size other than the preset's reaches `generateImages`' check as it is.
 */
export function readInteraction(
  httpStatus: number,
  text: string,
  model: { key: string; rates: TokenRates },
): InteractionOutcome {
  const json = parseJson(text);
  if (httpStatus < 200 || httpStatus >= 300) {
    const body = ErrorBodySchema.safeParse(json);
    if (!body.success) {
      return {
        ok: false,
        costUsd: 0,
        error: errorOfCode(
          httpStatus,
          null,
          `HTTP ${httpStatus}: ${summary(text)}`,
        ),
      };
    }
    const { code, status, message, details, errors } = body.data.error;
    const named = typeof code === "string" ? code : (status ?? null);
    const reasons = [...(details ?? []), ...(errors ?? [])].flatMap((d) =>
      d.reason === undefined ? [] : [d.reason],
    );
    return {
      ok: false,
      costUsd: 0,
      error: errorOfCode(
        httpStatus,
        named,
        message ?? `HTTP ${httpStatus}${named ? ` ${named}` : ""}`,
        reasons,
      ),
    };
  }
  const parsed = InteractionSchema.safeParse(json);
  if (!parsed.success) {
    return {
      ok: false,
      costUsd: null,
      error: {
        kind: "provider-failed",
        message: `Google answered an interaction of unknown shape: ${summary(text)}`,
        retryable: false,
      },
    };
  }
  const interaction = parsed.data;
  const spent = costOfUsage(interaction.usage, model.rates);
  if (interaction.status !== "completed") {
    const first = interaction.errors?.find((e) => e.code || e.message);
    const message =
      first?.message ??
      `the interaction ended ${interaction.status} with no error named`;
    return {
      ok: false,
      costUsd: spent,
      error:
        first?.code !== undefined
          ? errorOfCode(null, first.code, message)
          : {
              kind: "provider-failed",
              message,
              retryable: interaction.status === "failed",
            },
    };
  }
  const output = (interaction.steps ?? [])
    .filter((step) => step.type === "model_output")
    .flatMap((step) => step.content ?? []);
  const last = output
    .filter((block) => block.type === "image" && block.data !== undefined)
    .at(-1);
  if (last?.data === undefined) {
    // A model that declines answers in words, finished: its words are the
    // reason, and asking again gets the same answer. With no words at all it
    // may just have missed (Google: it "won't always follow" the image count).
    const said = output
      .flatMap((block) =>
        block.type === "text" && block.text !== undefined ? [block.text] : [],
      )
      .join(" ")
      .trim();
    return {
      ok: false,
      costUsd: spent,
      error:
        said === ""
          ? {
              kind: "provider-failed",
              message: "Google finished the interaction without an image",
              retryable: true,
            }
          : {
              kind: "provider-failed",
              message: `Google answered without an image: ${said.length > 500 ? `${said.slice(0, 500)}…` : said}`,
              retryable: false,
            },
    };
  }
  if (last.mime_type === undefined) {
    return {
      ok: false,
      costUsd: spent,
      error: {
        kind: "provider-failed",
        message: "Google's image block names no mime_type",
        retryable: false,
      },
    };
  }
  const bytes = new Uint8Array(Buffer.from(last.data, "base64"));
  const read = readImageSize(bytes);
  if (read.kind !== "size") {
    return {
      ok: false,
      costUsd: spent,
      error: {
        kind: "provider-failed",
        message: `Google's image (${last.mime_type}, ${bytes.length} bytes) is not a readable image (${read.kind})`,
        retryable: false,
      },
    };
  }
  return {
    ok: true,
    costUsd: spent,
    image: {
      bytes,
      mime: last.mime_type,
      width: read.size.width,
      height: read.size.height,
      revisedPrompt: null,
      seed: null,
      providerState: {
        interactionId: interaction.id,
        model: model.key,
      } satisfies GoogleState,
    },
  };
}
