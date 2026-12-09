import { expect, test } from "bun:test";
import { readImageSize } from "@plugins/packages/plugins/image-size/core";
import {
  ImageProviderIdSchema,
  imageModelId,
  type GenerationSettings,
} from "@plugins/media/plugins/image-gen/plugins/providers/core";
import { FAKE_MODEL, FAKE_PROVIDER_ID, fakeImageProvider } from "./fake";

const provider = ImageProviderIdSchema.parse(FAKE_PROVIDER_ID);
const model = {
  ...FAKE_MODEL,
  id: imageModelId(provider, FAKE_MODEL.key),
  provider,
};
const generate = (r: ReturnType<typeof request>) =>
  fakeImageProvider.generate(r, signal);
const signal = new AbortController().signal;
const settings: GenerationSettings = {
  size: "landscape",
  quality: "low",
  count: 2,
  transparent: false,
};

function request(prompt: string, over: Partial<GenerationSettings> = {}) {
  return {
    model,
    prompt,
    settings: { ...settings, ...over },
    references: [],
    continueFrom: null,
  };
}

/** The made images of a batch, failing the test on a failed slot. */
function made(r: Awaited<ReturnType<typeof generate>>) {
  if (r.ok !== true)
    throw new Error(`expected a batch, got ${JSON.stringify(r)}`);
  return r.slots.map((s) => {
    if (!s.ok)
      throw new Error(`expected an image, got ${JSON.stringify(s.error)}`);
    return s.image;
  });
}

test("makes count PNGs of the preset's exact size, as the contract requires", async () => {
  const r = await generate(request("a fox"));
  const images = made(r);
  expect(images).toHaveLength(2);
  for (const image of images) {
    expect(image.mime).toBe("image/png");
    expect(readImageSize(image.bytes)).toEqual({
      kind: "size",
      size: { width: 768, height: 512 },
    });
  }
  expect(r.ok === true && r.costUsd).toBe(0);
});

test("is deterministic, and differs per prompt and per index", async () => {
  const a = made(await generate(request("a fox")));
  const b = made(await generate(request("a fox")));
  const c = made(await generate(request("a cat")));
  expect(a[0]!.bytes).toEqual(b[0]!.bytes);
  expect(a[0]!.bytes).not.toEqual(a[1]!.bytes);
  expect(a[0]!.bytes).not.toEqual(c[0]!.bytes);
});

test("[fail:<kind>] fails the whole request with that provider error, billing nothing", async () => {
  const r = await generate(request("x [fail:out-of-credit]"));
  expect(r).toEqual({
    ok: false,
    error: { kind: "out-of-credit" },
    costUsd: 0,
  });
});

test("[fail-last:<kind>] fails only the batch's last image: a partial batch", async () => {
  const r = await generate(
    request("x [fail-last:content-rejected]", { count: 3 }),
  );
  if (r.ok !== true) throw new Error("expected a batch");
  expect(r.slots.map((s) => s.ok)).toEqual([true, true, false]);
  expect(r.slots[2]).toEqual({
    ok: false,
    error: {
      kind: "content-rejected",
      message: "the fake provider was asked to fail (content-rejected)",
    },
  });
});

test("[handoff:<n>] hands off, then answers its pictures on its n-th collect", async () => {
  const { collect } = fakeImageProvider;
  if (collect === undefined) throw new Error("the fake collects");
  const prompt = "a fox [handoff:2]";
  const first = await generate(request(prompt));
  expect(first).toEqual({
    ok: "handoff",
    ticket: { prompt, checksLeft: 2 },
    checkAfterMs: 1000,
  });
  if (first.ok !== "handoff") throw new Error("unreachable");
  const second = await collect(
    { model, settings, ticket: first.ticket },
    signal,
  );
  expect(second).toEqual({
    ok: "handoff",
    ticket: { prompt, checksLeft: 1 },
    checkAfterMs: 1000,
  });
  if (second.ok !== "handoff") throw new Error("unreachable");
  const done = await collect(
    { model, settings, ticket: second.ticket },
    signal,
  );
  const images = made(done);
  expect(images.map((i) => [i.width, i.height])).toEqual([
    [768, 512],
    [768, 512],
  ]);
});
