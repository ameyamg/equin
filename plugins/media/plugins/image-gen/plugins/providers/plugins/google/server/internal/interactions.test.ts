import { describe, expect, test } from "bun:test";
import { type ImageModel } from "@plugins/media/plugins/image-gen/plugins/providers/core";
import type { ProviderRequest } from "@plugins/media/plugins/image-gen/plugins/providers/server";
import { GOOGLE_IMAGE_MODELS } from "./models";
import {
  costOfUsage,
  interactionBody,
  previousInteractionIdOf,
  readInteraction,
} from "./interactions";

const NB3 = GOOGLE_IMAGE_MODELS[0]!;
/** The model as the registry derives it (its id `<provider>/<key>`). */
const model = {
  ...NB3.spec,
  id: `google/${NB3.spec.key}`,
  provider: "google",
} as ImageModel;

/** A PNG's signature and IHDR chunk: all readImageSize reads. */
function pngHeader(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12); // "IHDR"
  view.setUint32(16, width);
  view.setUint32(20, height);
  bytes.set([8, 6, 0, 0, 0], 24);
  return bytes;
}

const M = { key: NB3.spec.key, rates: NB3.rates };

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

function request(
  over: Partial<ProviderRequest["settings"]> = {},
): ProviderRequest {
  return {
    model,
    prompt: "a fox in the snow, watercolor",
    settings: {
      size: "landscape",
      quality: null,
      count: 1,
      transparent: false,
      ...over,
    },
    references: [],
    continueFrom: null,
  };
}

/** A completed interaction as aistudio.google.com/api-reference/interactions-api documents it. */
function completed(steps: unknown[], usage?: unknown): string {
  return JSON.stringify({
    created: "2026-12-08T10:00:00Z",
    id: "v1_ChdXS0l4abc",
    model: "gemini-nano-banana-3",
    object: "interaction",
    status: "completed",
    steps,
    updated: "2026-12-08T10:00:09Z",
    ...(usage === undefined ? {} : { usage }),
  });
}

describe("interactionBody", () => {
  test("prompt first, then each reference as an inline image block; 1K at the preset's ratio; opaque → JPEG", () => {
    const body = interactionBody(
      {
        ...request(),
        references: [
          { bytes: new Uint8Array([1, 2, 3]), mime: "image/png" },
          { bytes: new Uint8Array([4]), mime: "image/jpeg" },
        ],
      },
      null,
    );
    expect(body).toEqual({
      model: "gemini-nano-banana-3",
      input: [
        { type: "text", text: "a fox in the snow, watercolor" },
        { type: "image", mime_type: "image/png", data: "AQID" },
        { type: "image", mime_type: "image/jpeg", data: "BA==" },
      ],
      response_format: {
        type: "image",
        aspect_ratio: "16:9",
        image_size: "1K",
        mime_type: "image/jpeg",
      },
      store: true,
    });
  });

  test("transparent asks for a PNG on a transparent background; a previous interaction continues it", () => {
    const body = interactionBody(
      request({ size: "portrait", transparent: true }),
      "v1_prev",
    );
    expect(body.response_format).toEqual({
      type: "image",
      aspect_ratio: "9:16",
      image_size: "1K",
      mime_type: "image/png",
      background: "transparent",
    });
    expect(body.previous_interaction_id).toBe("v1_prev");
  });
});

describe("previousInteractionIdOf", () => {
  test("null starts fresh; the same model's state continues; another model's is dropped; anything else is a bug", () => {
    expect(previousInteractionIdOf(null, "gemini-nano-banana-3")).toBeNull();
    const state = { interactionId: "v1_x", model: "gemini-nano-banana-3" };
    expect(previousInteractionIdOf(state, "gemini-nano-banana-3")).toBe("v1_x");
    expect(previousInteractionIdOf(state, "gemini-3-pro-image")).toBeNull();
    expect(() =>
      previousInteractionIdOf("v1_x", "gemini-nano-banana-3"),
    ).toThrow(/interactionId/);
    expect(() =>
      previousInteractionIdOf({ interactionId: "", model: "m" }, "m"),
    ).toThrow(/interactionId/);
  });
});

describe("readInteraction", () => {
  const usage = {
    input_tokens_by_modality: [{ modality: "text", tokens: 10 }],
    output_tokens_by_modality: [{ modality: "image", tokens: 1120 }],
    total_input_tokens: 10,
    total_output_tokens: 1120,
    total_thought_tokens: 200,
    total_tokens: 1330,
  };

  test("the last image of the model's output is the image, its pixels read from its bytes, its id the state", () => {
    const interim = pngHeader(512, 512);
    const final = pngHeader(1344, 756);
    const out = readInteraction(
      200,
      completed(
        [
          {
            type: "thought",
            summary: [
              { type: "image", mime_type: "image/png", data: b64(interim) },
            ],
          },
          {
            type: "model_output",
            content: [
              { type: "text", text: "Here is your fox." },
              { type: "image", mime_type: "image/png", data: b64(final) },
            ],
          },
        ],
        usage,
      ),
      M,
    );
    if (!out.ok) throw new Error(JSON.stringify(out.error));
    expect(out.image.width).toBe(1344);
    expect(out.image.height).toBe(756);
    expect(out.image.mime).toBe("image/png");
    expect(out.image.bytes).toEqual(final);
    expect(out.image.providerState).toEqual({
      interactionId: "v1_ChdXS0l4abc",
      model: "gemini-nano-banana-3",
    });
    expect(out.image.revisedPrompt).toBeNull();
    // 10 in × $1.50 + 1,120 image × $30 + 200 thought × $7.50, per 1M.
    expect(out.costUsd).toBeCloseTo(0.035115, 9);
  });

  test("no usage reported → no cost figure", () => {
    const out = readInteraction(
      200,
      completed([
        {
          type: "model_output",
          content: [
            {
              type: "image",
              mime_type: "image/png",
              data: b64(pngHeader(1024, 1024)),
            },
          ],
        },
      ]),
      M,
    );
    expect(out.ok && out.costUsd).toBeNull();
  });

  test("a completed interaction with neither image nor words is a retryable failure", () => {
    const out = readInteraction(
      200,
      completed([{ type: "model_output", content: [] }]),
      M,
    );
    expect(out).toEqual({
      ok: false,
      error: {
        kind: "provider-failed",
        message: "Google finished the interaction without an image",
        retryable: true,
      },
      // No usage reported: what it billed is unknown.
      costUsd: null,
    });
  });

  test("a model that declines in words: its words are the message, not retried", () => {
    const out = readInteraction(
      200,
      completed([
        {
          type: "model_output",
          content: [{ type: "text", text: "I can't make that image." }],
        },
      ]),
      M,
    );
    expect(out).toEqual({
      ok: false,
      error: {
        kind: "provider-failed",
        message: "Google answered without an image: I can't make that image.",
        retryable: false,
      },
      costUsd: null,
    });
  });

  test("an image Google sends without its type, or unreadable, is a failure, never a guess", () => {
    const untyped = readInteraction(
      200,
      completed([
        {
          type: "model_output",
          content: [{ type: "image", data: b64(pngHeader(8, 8)) }],
        },
      ]),
      M,
    );
    expect(!untyped.ok && untyped.error.kind).toBe("provider-failed");
    const garbage = readInteraction(
      200,
      completed([
        {
          type: "model_output",
          content: [{ type: "image", mime_type: "image/png", data: "AAAA" }],
        },
      ]),
      M,
    );
    expect(!garbage.ok && garbage.error.kind).toBe("provider-failed");
  });

  test("a failed interaction's error code is mapped: a safety block is content-rejected", () => {
    const body = JSON.stringify({
      id: "v1_x",
      status: "failed",
      steps: [],
      errors: [
        {
          code: "image_safety",
          message: "Safety violations blocked image generation.",
        },
      ],
    });
    expect(readInteraction(200, body, M)).toEqual({
      ok: false,
      error: {
        kind: "content-rejected",
        message: "Safety violations blocked image generation.",
      },
      costUsd: null,
    });
  });

  test("an interaction that ran and failed bills its usage", () => {
    const body = JSON.stringify({
      id: "v1_x",
      status: "failed",
      steps: [],
      errors: [{ code: "image_safety", message: "blocked" }],
      usage: { total_input_tokens: 1000 },
    });
    const out = readInteraction(200, body, M);
    expect(!out.ok && out.costUsd).toBeCloseTo(
      costOfUsage({ total_input_tokens: 1000 }, M.rates) ?? -1,
      12,
    );
  });

  test("an unfinished interaction naming no error is a failure saying its status", () => {
    const out = readInteraction(
      200,
      JSON.stringify({ id: "v1_x", status: "incomplete", steps: [] }),
      M,
    );
    expect(out).toEqual({
      ok: false,
      error: {
        kind: "provider-failed",
        message: "the interaction ended incomplete with no error named",
        retryable: false,
      },
      costUsd: null,
    });
  });

  const err = (code: string, message = "m") =>
    JSON.stringify({ error: { code, message } });
  test.each([
    [401, err("authentication"), { kind: "key-refused" }],
    [402, err("payment_required"), { kind: "out-of-credit" }],
    [
      400,
      err("failed_precondition", "Billing is not enabled for this project."),
      { kind: "out-of-credit" },
    ],
    [
      400,
      err("image_prohibited_content"),
      { kind: "content-rejected", message: "m" },
    ],
    [400, err("invalid_request"), { kind: "invalid-request", message: "m" }],
    [
      429,
      err("rate_limit_exceeded"),
      { kind: "provider-failed", message: "m", retryable: true },
    ],
    [
      503,
      err("service_unavailable"),
      { kind: "provider-failed", message: "m", retryable: true },
    ],
    [
      403,
      err(
        "permission_denied",
        "Your API key was reported as leaked. Please use another API key.",
      ),
      { kind: "key-refused" },
    ],
    [
      403,
      err("permission_denied", "This project requires verification."),
      {
        kind: "provider-failed",
        message:
          "Google refused the key's project: This project requires verification.",
        retryable: false,
      },
    ],
    [
      400,
      JSON.stringify({
        error: {
          code: 400,
          message: "API key not valid. Please pass a valid API key.",
          status: "INVALID_ARGUMENT",
          details: [
            {
              "@type": "type.googleapis.com/google.rpc.ErrorInfo",
              reason: "API_KEY_INVALID",
              domain: "googleapis.com",
            },
          ],
        },
      }),
      { kind: "key-refused" },
    ],
    [
      429,
      JSON.stringify({
        error: {
          code: 429,
          message:
            "You exceeded your current quota. Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 0, model: gemini-nano-banana-3",
          status: "RESOURCE_EXHAUSTED",
        },
      }),
      { kind: "out-of-credit" },
    ],
    [
      400,
      JSON.stringify({
        error: { code: 400, status: "INVALID_ARGUMENT", message: "bad" },
      }),
      { kind: "invalid-request", message: "bad" },
    ],
    [
      502,
      "<html><title>502</title></html>",
      {
        kind: "provider-failed",
        message: "HTTP 502: <html><title>502</title></html>",
        retryable: true,
      },
    ],
  ] as const)("HTTP %i %s → the contract's error", (status, body, error) => {
    // An error answer bills nothing.
    expect(readInteraction(status, body, M)).toEqual({
      ok: false,
      error,
      costUsd: 0,
    });
  });

  test("an unknown previous interaction says it may have expired", () => {
    const out = readInteraction(
      404,
      err("not_found", "Interaction not found."),
      M,
    );
    expect(!out.ok && out.error.kind).toBe("invalid-request");
    expect(
      !out.ok && out.error.kind === "invalid-request" && out.error.message,
    ).toContain("expired");
  });
});

describe("costOfUsage", () => {
  test("text output beside the image and thinking share the text rate", () => {
    expect(
      costOfUsage(
        {
          total_input_tokens: 1000,
          total_output_tokens: 1150,
          total_thought_tokens: 50,
          output_tokens_by_modality: [
            { modality: "image", tokens: 1120 },
            { modality: "text", tokens: 30 },
          ],
        },
        { input: 2, imageOutput: 120, textAndThinkingOutput: 12 },
      ),
    ).toBeCloseTo((1000 * 2 + 1120 * 120 + 80 * 12) / 1e6, 12);
  });
});
