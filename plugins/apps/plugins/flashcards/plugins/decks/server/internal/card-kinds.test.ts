import { afterEach, describe, expect, test } from "bun:test";
import { z } from "zod";
import { collectContributions } from "@plugins/framework/plugins/server-core/core";
import { clearCollectedContributions } from "@plugins/framework/plugins/server-core/core/testing";
import { defineCardKind } from "../../core";
import { cardKindOf, FlashcardsServer } from "./card-kinds";

const spec = (id: string, generates?: { what: string }) =>
  defineCardKind({
    id,
    label: id,
    faces: [
      { id: "front", label: "Front" },
      { id: "back", label: "Back" },
    ],
    defaultDirection: { show: ["front"], recall: ["back"] },
    payload: z.object({ front: z.string(), back: z.string() }),
    payloadHelp: "{ front, back }",
    identity: (p) => p.front,
    summary: (p) => p.front,
    ...(generates === undefined ? {} : { generates }),
  });

const plain = spec("plain");
const derived = spec("derived", { what: "sentences" });
const derive = (payloads: readonly unknown[]) =>
  Promise.resolve(
    payloads.map(() => ({ ok: true as const, derived: { svg: "x" } })),
  );
const generate = () => Promise.resolve({ payloads: [], refused: [] });

afterEach(() => clearCollectedContributions());

describe("cardKindOf joins a kind to its writer", () => {
  test("a kind with no writer here: its kind alone, nothing derived (a browser host)", () => {
    collectContributions([
      {
        id: "k",
        contributions: [FlashcardsServer.CardKind({ kind: derived })],
      },
    ]);
    const k = cardKindOf("derived");
    expect(k?.kind).toBe(derived);
    expect(k?.derive).toBeUndefined();
    expect(k?.generate).toBeUndefined();
  });

  test("a kind and its writer: derive and generate joined (the desktop)", () => {
    collectContributions([
      {
        id: "k",
        contributions: [FlashcardsServer.CardKind({ kind: derived })],
      },
      {
        id: "k#machine",
        contributions: [
          FlashcardsServer.CardKindWriter({ kind: derived, derive, generate }),
        ],
      },
    ]);
    const k = cardKindOf("derived");
    expect(k?.derive).toBe(derive);
    expect(k?.generate).toBe(generate);
  });

  test("a kind not declared here: null", () => {
    collectContributions([
      { id: "k", contributions: [FlashcardsServer.CardKind({ kind: plain })] },
    ]);
    expect(cardKindOf("derived")).toBeNull();
  });

  test("a writer whose kind no CardKind declares: throws", () => {
    collectContributions([
      {
        id: "k#machine",
        contributions: [
          FlashcardsServer.CardKindWriter({ kind: derived, derive }),
        ],
      },
    ]);
    expect(() => cardKindOf("derived")).toThrow(/no CardKind declares/);
  });

  test("a generate for a kind whose core declares no generates: throws", () => {
    collectContributions([
      { id: "k", contributions: [FlashcardsServer.CardKind({ kind: plain })] },
      {
        id: "k#machine",
        contributions: [
          FlashcardsServer.CardKindWriter({ kind: plain, generate }),
        ],
      },
    ]);
    expect(() => cardKindOf("plain")).toThrow(/generates/);
  });

  test("a writer naming another object with the same id: throws", () => {
    collectContributions([
      { id: "k", contributions: [FlashcardsServer.CardKind({ kind: plain })] },
      {
        id: "k#machine",
        contributions: [
          FlashcardsServer.CardKindWriter({ kind: spec("plain"), derive }),
        ],
      },
    ]);
    expect(() => cardKindOf("plain")).toThrow(/another kind object/);
  });
});
