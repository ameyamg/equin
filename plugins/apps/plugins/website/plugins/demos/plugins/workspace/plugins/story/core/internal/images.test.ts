import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readImageSize } from "@plugins/packages/plugins/image-size/core";
import {
  igcIdKind,
  igrIdKind,
  imgIdKind,
} from "@plugins/media/plugins/image-gen/plugins/images/core";
import { DEMO_IMAGES, RECIPES_IMAGE_REQUESTS } from "./images";
import { conversationId, storyByKey } from "./stories";

const { sends } = DEMO_IMAGES;
const variants = sends.flatMap((s) => s.variants);
const images = variants.flatMap((v) => v.images);
/** The workspace demo's `data/` folder, which every `dataPath` is below. */
const DATA_DIR = join(import.meta.dir, "../../../../data");

test("every id is a real id of its kind, carries demo, and is unique", () => {
  const requestIds = variants.map((v) => v.requestId);
  const imageIds = images.map((i) => i.id);
  const comparisonIds = sends.flatMap((s) =>
    s.comparisonId === undefined ? [] : [s.comparisonId],
  );
  expect(requestIds.filter((id) => !igrIdKind.is(id))).toEqual([]);
  expect(imageIds.filter((id) => !imgIdKind.is(id))).toEqual([]);
  expect(comparisonIds.filter((id) => !igcIdKind.is(id))).toEqual([]);
  const all = [...requestIds, ...imageIds, ...comparisonIds];
  expect(all.filter((id) => !id.includes("demo"))).toEqual([]);
  expect(new Set(requestIds).size).toBe(requestIds.length);
  expect(new Set(imageIds).size).toBe(imageIds.length);
});

test("every image is a committed JPEG of at most 1024 px", () => {
  for (const image of images) {
    const path = join(DATA_DIR, image.dataPath);
    expect(existsSync(path), image.dataPath).toBe(true);
    expect(image.dataPath).toMatch(/^images\/.+\.jpg$/);
    const read = readImageSize(new Uint8Array(readFileSync(path)));
    if (read.kind !== "size")
      throw new Error(`${image.dataPath}: ${read.kind}`);
    expect(
      Math.max(read.size.width, read.size.height),
      image.dataPath,
    ).toBeLessThanOrEqual(1024);
  }
});

test("Google's models only, and a comparison of two of them", () => {
  expect(variants.filter((v) => !v.model.startsWith("google/"))).toEqual([]);
  const comparisons = sends.filter((s) => s.comparisonId !== undefined);
  expect(comparisons.length).toBe(1);
  const models = comparisons[0]!.variants.map((v) => v.model);
  expect(new Set(models).size).toBe(2);
  // A comparison has several variants; a plain send has one.
  for (const s of sends)
    expect(s.variants.length > 1).toBe(s.comparisonId !== undefined);
});

test("an iteration names an image of an earlier send", () => {
  const iterations = sends.filter((s) => (s.references ?? []).length > 0);
  expect(iterations.length).toBeGreaterThanOrEqual(2);
  for (const send of iterations)
    for (const ref of send.references ?? []) {
      const from = sends.find((s) =>
        s.variants.some((v) => v.images.some((i) => i.id === ref)),
      );
      expect(from, ref).toBeDefined();
      expect(from!.sentAgoMs).toBeGreaterThan(send.sentAgoMs);
    }
});

test("the agent's images are the recipes conversation's, in its transcript's calls", () => {
  const recipes = conversationId(storyByKey("recipes"));
  const agent = sends.filter((s) => s.by.kind === "agent");
  expect(agent.length).toBeGreaterThan(0);
  for (const s of agent)
    expect(s.by).toEqual({ kind: "agent", conversationId: recipes });
  expect(agent.flatMap((s) => s.variants.map((v) => v.requestId))).toEqual([
    ...RECIPES_IMAGE_REQUESTS,
  ]);
  // Inside the session: after it started.
  const story = storyByKey("recipes");
  for (const s of agent) expect(s.sentAgoMs).toBeLessThan(story.startedAgo);
});
