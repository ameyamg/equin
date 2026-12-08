import { describe, expect, test } from "bun:test";
import {
  imageModelId,
  type GenerationSettings,
  type ImageModel,
  type ImageProviderId,
} from "@plugins/media/plugins/image-gen/plugins/providers/core";
import type {
  ProviderRequest,
  ProviderResult,
} from "@plugins/media/plugins/image-gen/plugins/providers/server";
import { RUNWARE_MODELS } from "./models";
import { buildInferenceTask } from "./request";
import { mapRunwareError, parseInferenceResponse } from "./response";
import { generateWithRunware, type GenerateDeps } from "./generate";

const TASK = "39d7207a-87ef-4c93-8082-1431f9c1dc97";
const PROVIDER = "runware" as ImageProviderId;

function model(key: string): ImageModel {
  const entry = RUNWARE_MODELS.find((m) => m.spec.key === key);
  if (!entry) throw new Error(key);
  return { ...entry.spec, id: imageModelId(PROVIDER, key), provider: PROVIDER };
}
const NANO = model("google:gemini-nano-banana@3");
const GPT = model("openai:gpt-image@2.6-sunburst");
const FLUX = model("bfl:flux@3-image");

function req(
  m: ImageModel,
  settings: Partial<GenerationSettings> = {},
  references: ProviderRequest["references"] = [],
): ProviderRequest {
  return {
    model: m,
    prompt: "a fox in the snow, watercolor",
    settings: {
      size: "square",
      quality: null,
      count: 1,
      transparent: false,
      ...settings,
    },
    references,
    continueFrom: null,
  };
}

/** A PNG's signature and IHDR — enough for its size to be read. */
function png(width: number, height: number): Uint8Array {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
  b.set([...Buffer.from("IHDR")], 12);
  new DataView(b.buffer).setUint32(16, width);
  new DataView(b.buffer).setUint32(20, height);
  return b;
}

/** A lossy WEBP's RIFF header (VP8 chunk) declaring `width`×`height`. */
function webp(width: number, height: number): Uint8Array {
  const b = new Uint8Array(30);
  b.set([...Buffer.from("RIFF")], 0);
  b.set([...Buffer.from("WEBPVP8 ")], 8);
  new DataView(b.buffer).setUint16(26, width, true);
  new DataView(b.buffer).setUint16(28, height, true);
  return b;
}

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

function row(bytes: Uint8Array, extra: Record<string, unknown> = {}) {
  return {
    taskType: "imageInference",
    taskUUID: TASK,
    imageUUID: crypto.randomUUID(),
    imageBase64Data: b64(bytes),
    seed: 42,
    cost: 0.0336,
    ...extra,
  };
}

describe("models", () => {
  test("the launch list: Nano Banana 3, GPT Image 2.6, FLUX 3, by their AIR ids", () => {
    expect(RUNWARE_MODELS.map((m) => m.spec.key)).toEqual([
      "google:gemini-nano-banana@3",
      "openai:gpt-image@2.6-sunburst",
      "bfl:flux@3-image",
    ]);
  });

  test("Nano Banana 3 and FLUX 3 sizes are pairs their schemas list exactly (1K 1:1, 3:2, 2:3)", () => {
    // From each model's schema.json oneOf of width×height pairs, read 2026-12-08.
    const listed = {
      nano: [
        "1024x1024",
        "1248x832",
        "832x1248",
        "1152x864",
        "864x1152",
        "1344x756",
        "756x1344",
      ],
      flux: [
        "1024x1024",
        "1248x832",
        "832x1248",
        "1360x768",
        "768x1360",
        "1216x864",
        "864x1216",
      ],
    };
    const pairs = (m: ImageModel) =>
      Object.values(m.sizes).map((p) => `${p.width}x${p.height}`);
    for (const pair of pairs(NANO)) expect(listed.nano).toContain(pair);
    for (const pair of pairs(FLUX)) expect(listed.flux).toContain(pair);
  });

  test("GPT Image's sizes keep its rules: multiples of 16, 0.66–8.29 MP, ratio 1:3–3:1", () => {
    for (const { width, height } of Object.values(GPT.sizes)) {
      expect(width % 16).toBe(0);
      expect(height % 16).toBe(0);
      expect(width * height).toBeGreaterThanOrEqual(655360);
      expect(width * height).toBeLessThanOrEqual(8294400);
      expect(width / height).toBeGreaterThanOrEqual(1 / 3);
      expect(width / height).toBeLessThanOrEqual(3);
    }
  });
});

describe("buildInferenceTask", () => {
  test("a Nano Banana text-to-image task: one sync task, base64 WEBP with its cost, opaque", () => {
    expect(
      buildInferenceTask(req(NANO, { count: 2, size: "landscape" }), TASK),
    ).toEqual([
      {
        taskType: "imageInference",
        taskUUID: TASK,
        model: "google:gemini-nano-banana@3",
        positivePrompt: "a fox in the snow, watercolor",
        width: 1248,
        height: 832,
        numberResults: 2,
        outputType: "base64Data",
        outputFormat: "WEBP",
        includeCost: true,
        settings: { background: "opaque" },
      },
    ]);
  });

  test("GPT Image: quality and a transparent background, as PNG", () => {
    const [task] = buildInferenceTask(
      req(GPT, { quality: "high", transparent: true, size: "portrait" }),
      TASK,
    ) as [Record<string, unknown>];
    expect(task.settings).toEqual({
      quality: "high",
      background: "transparent",
    });
    expect(task.outputFormat).toBe("PNG");
    expect([task.width, task.height]).toEqual([832, 1248]);
  });

  test("FLUX takes no settings; references go as data URIs in inputs.referenceImages", () => {
    const [task] = buildInferenceTask(
      req(FLUX, {}, [{ bytes: new Uint8Array([1, 2, 3]), mime: "image/png" }]),
      TASK,
    ) as [Record<string, unknown>];
    expect(task.settings).toBeUndefined();
    expect(task.inputs).toEqual({
      referenceImages: ["data:image/png;base64,AQID"],
    });
  });

  test("no inputs without references (Runware's referenceImages takes at least one)", () => {
    const [task] = buildInferenceTask(req(NANO), TASK) as [
      Record<string, unknown>,
    ];
    expect(task.inputs).toBeUndefined();
  });
});

/** The made images of a batch, failing the test on a whole-request failure. */
function batch(result: ProviderResult) {
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result;
}

describe("parseInferenceResponse", () => {
  test("a success: every image's bytes, its size and format read from them, seed, the summed cost", () => {
    const body = {
      data: [row(webp(1024, 1024)), row(png(1024, 1024), { cost: 0.04 })],
    };
    const result = batch(
      parseInferenceResponse(200, JSON.stringify(body), TASK, 2),
    );
    expect(
      result.slots.map(
        (s) =>
          s.ok && [s.image.mime, s.image.width, s.image.height, s.image.seed],
      ),
    ).toEqual([
      ["image/webp", 1024, 1024, 42],
      ["image/png", 1024, 1024, 42],
    ]);
    expect(
      result.slots[0]!.ok && result.slots[0]!.image.providerState,
    ).toBeNull();
    expect(result.costUsd).toBeCloseTo(0.0736, 10);
  });

  test("the real size is reported, so the contract can refuse a snapped one", () => {
    const body = { data: [row(webp(1264, 848))] };
    const [slot] = batch(
      parseInferenceResponse(200, JSON.stringify(body), TASK, 1),
    ).slots;
    expect(slot!.ok && [slot!.image.width, slot!.image.height]).toEqual([
      1264, 848,
    ]);
  });

  test("a row without cost makes the cost unknown, not a smaller sum", () => {
    const { cost: _cost, ...noCost } = row(webp(1024, 1024));
    const body = { data: [row(webp(1024, 1024)), noCost] };
    expect(
      batch(parseInferenceResponse(200, JSON.stringify(body), TASK, 2)).costUsd,
    ).toBeNull();
  });

  test("a partial batch keeps the images made; the rest fail with Runware's error; the cost is Runware's", () => {
    const body = {
      data: [row(webp(1024, 1024))],
      errors: [
        {
          code: "rejectedContent",
          message: "Flagged.",
          retryable: false,
          taskUUID: TASK,
        },
      ],
    };
    const result = batch(
      parseInferenceResponse(200, JSON.stringify(body), TASK, 3),
    );
    expect(result.slots.map((s) => s.ok)).toEqual([true, false, false]);
    expect(result.slots[1]).toEqual({
      ok: false,
      error: { kind: "content-rejected", message: "Flagged." },
    });
    expect(result.costUsd).toBeCloseTo(0.0336, 10);
  });

  test("fewer images than asked, with no error, fails the missing slots", () => {
    const body = { data: [row(webp(1024, 1024))] };
    const result = batch(
      parseInferenceResponse(200, JSON.stringify(body), TASK, 2),
    );
    expect(result.slots.map((s) => s.ok)).toEqual([true, false]);
    expect(!result.slots[1]!.ok && result.slots[1]!.error.kind).toBe(
      "provider-failed",
    );
  });

  test("a task still processing past the sync window: the made images kept, the cost unknown", () => {
    const body = {
      data: [
        row(webp(1024, 1024)),
        { taskType: "imageInference", taskUUID: TASK, status: "processing" },
      ],
    };
    const result = batch(
      parseInferenceResponse(200, JSON.stringify(body), TASK, 2),
    );
    expect(result.slots.map((s) => s.ok)).toEqual([true, false]);
    expect(result.costUsd).toBeNull();
  });

  test("only a processing row is a whole failure of unknown cost", () => {
    const body = {
      data: [
        { taskType: "imageInference", taskUUID: TASK, status: "processing" },
      ],
    };
    const result = parseInferenceResponse(200, JSON.stringify(body), TASK, 1);
    expect(result.ok === false && [result.error.kind, result.costUsd]).toEqual([
      "provider-failed",
      null,
    ]);
  });

  test("bytes that are no image fail that slot alone", () => {
    const body = {
      data: [row(webp(1024, 1024)), row(new Uint8Array([1, 2, 3, 4]))],
    };
    const result = batch(
      parseInferenceResponse(200, JSON.stringify(body), TASK, 2),
    );
    expect(result.slots.map((s) => s.ok)).toEqual([true, false]);
  });

  test("a whole task failure after it ran: its error, cost unknown", () => {
    const body = {
      errors: [
        {
          code: "failedGeneration",
          message: "The task could not be completed.",
          retryable: true,
          taskUUID: TASK,
        },
      ],
    };
    expect(parseInferenceResponse(502, JSON.stringify(body), TASK, 2)).toEqual({
      ok: false,
      error: {
        kind: "provider-failed",
        message: "failedGeneration: The task could not be completed.",
        retryable: true,
      },
      costUsd: null,
    });
  });

  test("a request error (refused before it ran) billed nothing", () => {
    const body = {
      errors: [{ code: "invalidValue", message: "bad width", taskUUID: TASK }],
    };
    expect(parseInferenceResponse(400, JSON.stringify(body), TASK, 1)).toEqual({
      ok: false,
      error: { kind: "invalid-request", message: "invalidValue: bad width" },
      costUsd: 0,
    });
  });

  test("more images than asked is a whole failure, Runware's cost kept", () => {
    const body = { data: [row(webp(1024, 1024)), row(webp(1024, 1024))] };
    const result = parseInferenceResponse(200, JSON.stringify(body), TASK, 1);
    expect(result.ok === false && [result.error.kind, result.costUsd]).toEqual([
      "provider-failed",
      0.0672,
    ]);
  });

  test("rows of another task are not this batch's", () => {
    const body = {
      data: [
        row(webp(1024, 1024)),
        row(webp(1024, 1024), { taskUUID: "other" }),
      ],
    };
    const result = batch(
      parseInferenceResponse(200, JSON.stringify(body), TASK, 1),
    );
    expect(result.slots).toHaveLength(1);
    expect(result.costUsd).toBeCloseTo(0.0336, 10);
  });

  test("a non-JSON body is a failure quoting it", () => {
    expect(parseInferenceResponse(503, "<html>down</html>", TASK, 1)).toEqual({
      ok: false,
      error: {
        kind: "provider-failed",
        message: "Runware answered HTTP 503, not JSON: <html>down</html>",
        retryable: true,
      },
      costUsd: null,
    });
  });

  test("401 for an unknown key (recorded live 2026-12-09) is key-refused, nothing billed", () => {
    const body = {
      errors: [
        {
          code: "invalidApiKey",
          message: "Invalid API key. Get one at https://my.runware.ai/signup",
          parameter: "apiKey",
          type: "string",
          taskType: "authentication",
          connectionDetails: "(rest call)",
          taskUUID: "N/A",
        },
      ],
    };
    expect(parseInferenceResponse(401, JSON.stringify(body), TASK, 1)).toEqual({
      ok: false,
      error: { kind: "key-refused" },
      costUsd: 0,
    });
  });

  test("402 is out-of-credit, nothing billed", () => {
    const body = {
      errors: [{ code: "insufficientCredits", message: "balance too low" }],
    };
    expect(parseInferenceResponse(402, JSON.stringify(body), TASK, 1)).toEqual({
      ok: false,
      error: { kind: "out-of-credit" },
      costUsd: 0,
    });
  });
});

describe("mapRunwareError", () => {
  const e = (code: string, extra: Record<string, unknown> = {}) => ({
    code,
    message: "m",
    ...extra,
  });
  test.each([
    [401, e("anything"), { kind: "key-refused" }],
    [
      403,
      e("forbidden"),
      {
        kind: "provider-failed",
        message:
          "Runware denied this key permission for image generation (forbidden: m)",
        retryable: false,
      },
    ],
    [402, e("insufficientBalance"), { kind: "out-of-credit" }],
    [
      400,
      e("rejectedContent", { retryable: false }),
      { kind: "content-rejected", message: "m" },
    ],
    [
      400,
      e("invalidValue"),
      { kind: "invalid-request", message: "invalidValue: m" },
    ],
    [
      400,
      e("rejectedRequest", { retryable: false }),
      {
        kind: "provider-failed",
        message: "rejectedRequest: m",
        retryable: false,
      },
    ],
    [
      502,
      e("unavailableProvider", { retryable: true }),
      {
        kind: "provider-failed",
        message: "unavailableProvider: m",
        retryable: true,
      },
    ],
    [
      504,
      e("timedOutTask", { retryable: false }),
      { kind: "provider-failed", message: "timedOutTask: m", retryable: false },
    ],
    [
      429,
      e("serviceOverloaded"),
      {
        kind: "provider-failed",
        message: "serviceOverloaded: m",
        retryable: true,
      },
    ],
    [
      500,
      e("legacyThing"),
      { kind: "provider-failed", message: "legacyThing: m", retryable: true },
    ],
  ] as const)("HTTP %i %o → %o", (status, error, want) => {
    expect(mapRunwareError(status, error)).toEqual(want);
  });
});

/** A fetch that never answers, rejecting on abort as the real one does (at once for a signal already aborted). */
const hangingFetch: GenerateDeps["fetch"] = (_url, init) =>
  new Promise((_resolve, reject) => {
    const signal = init.signal!;
    if (signal.aborted) reject(signal.reason);
    signal.addEventListener("abort", () => reject(signal.reason));
  });

describe("generateWithRunware", () => {
  function deps(over: Partial<GenerateDeps>): GenerateDeps {
    return {
      key: async () => "rw-key",
      fetch: async () => new Response("{}", { status: 200 }),
      budgetMs: 5_000,
      taskUUID: () => TASK,
      ...over,
    };
  }

  test("no stored key is not-connected, and nothing is called", async () => {
    let called = false;
    const result = await generateWithRunware(
      req(NANO),
      new AbortController().signal,
      deps({
        key: async () => null,
        fetch: async () => ((called = true), new Response("")),
      }),
    );
    expect(result).toEqual({
      ok: false,
      error: { kind: "not-connected" },
      costUsd: 0,
    });
    expect(called).toBe(false);
  });

  test("one POST with the key as a Bearer header, answered as images", async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const result = await generateWithRunware(
      req(NANO),
      new AbortController().signal,
      deps({
        fetch: async (url, init) => {
          seen.push({ url, init });
          return new Response(
            JSON.stringify({ data: [row(webp(1024, 1024))] }),
          );
        },
      }),
    );
    expect(result.ok).toBe(true);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.url).toBe("https://api.runware.ai/v1");
    expect(
      (seen[0]!.init.headers as Record<string, string>).Authorization,
    ).toBe("Bearer rw-key");
    expect(JSON.parse(seen[0]!.init.body as string)[0].taskUUID).toBe(TASK);
  });

  test("no answer within the budget is a provider failure not to retry (a resent task bills again), of unknown cost", async () => {
    const result = await generateWithRunware(
      req(NANO),
      new AbortController().signal,
      deps({
        budgetMs: 20,
        fetch: hangingFetch,
      }),
    );
    expect(result.ok === false && result.error).toMatchObject({
      kind: "provider-failed",
      retryable: false,
    });
    expect(result.costUsd).toBeNull();
  });

  test("the caller's abort rejects instead of answering", async () => {
    const controller = new AbortController();
    const pending = generateWithRunware(
      req(NANO),
      controller.signal,
      deps({
        fetch: hangingFetch,
      }),
    );
    controller.abort(new Error("closed"));
    expect(pending).rejects.toThrow("closed");
  });

  test("an unreachable host is a provider failure not to retry blindly, of unknown cost", async () => {
    const result = await generateWithRunware(
      req(NANO),
      new AbortController().signal,
      deps({
        fetch: async () => {
          throw new TypeError("fetch failed");
        },
      }),
    );
    expect(result).toEqual({
      ok: false,
      error: {
        kind: "provider-failed",
        message: `Could not reach Runware, or the connection dropped (task ${TASK}): fetch failed — if it dropped after the task was sent, asking again may pay twice`,
        retryable: false,
      },
      costUsd: null,
    });
  });
});
