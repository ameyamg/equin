import { describe, expect, test } from "bun:test";
import {
  FIT_INPUT_MESSAGE,
  FIT_HEIGHT_MESSAGE,
  FIT_MAX_HEIGHT,
  fitDocument,
  mintNonce,
  reportedInput,
  reportedHeight,
} from "./fit-document";

describe("fitDocument", () => {
  test("the policy and the reporter come first, after the doctype", () => {
    const doc = fitDocument("<!DOCTYPE html><html><body>x</body>", "N0nce");
    expect(doc.startsWith("<!DOCTYPE html><meta")).toBe(true);
    expect(doc).toContain(`script-src 'nonce-N0nce'`);
    expect(doc).toContain(`<script nonce="N0nce">`);
    expect(doc.endsWith("<html><body>x</body>")).toBe(true);
  });

  test("the root's sizing comes first, in a layer the markup cannot outrank", () => {
    const doc = fitDocument(
      "<!doctype html><style>html,body{height:100%!important}</style>",
      "n",
    );
    const ours = doc.indexOf("@layer equin-fit-root");
    expect(ours).toBeGreaterThan(0);
    expect(ours).toBeLessThan(doc.indexOf("height:100%"));
  });

  test("no doctype: prepended", () => {
    expect(fitDocument("<p>x</p>", "n").startsWith("<meta")).toBe(true);
  });

  test("a nonce is fresh each time", () => {
    expect(mintNonce()).not.toBe(mintNonce());
  });
});

describe("reportedHeight", () => {
  test("reads the reporter's message only", () => {
    expect(reportedHeight({ type: FIT_HEIGHT_MESSAGE, height: 12.2 })).toBe(13);
    expect(reportedHeight({ type: "other", height: 12 })).toBeNull();
    expect(
      reportedHeight({ type: FIT_HEIGHT_MESSAGE, height: "1" }),
    ).toBeNull();
    expect(reportedHeight({ type: FIT_HEIGHT_MESSAGE, height: -1 })).toBeNull();
    expect(reportedHeight(null)).toBeNull();
    expect(
      reportedHeight({ type: FIT_HEIGHT_MESSAGE, height: FIT_MAX_HEIGHT * 2 }),
    ).toBe(FIT_MAX_HEIGHT);
  });
});

describe("reportedInput", () => {
  const T = FIT_INPUT_MESSAGE;
  test("the reporter says what the reader does inside the document", () => {
    const doc = fitDocument("<p>x</p>", "n");
    expect(doc).toContain(T);
    for (const type of ["wheel", "touchstart", "touchmove", "keydown"])
      expect(doc).toContain(`"${type}"`);
  });
  test("reads a wheel, a touch and a key; nothing else", () => {
    expect(reportedInput({ type: T, input: "wheel", dx: 0, dy: -40 })).toEqual({
      kind: "wheel",
      deltaX: 0,
      deltaY: -40,
    });
    expect(
      reportedInput({ type: T, input: "touchmove", x: 10, y: 20, n: 1 }),
    ).toEqual({ kind: "touchmove", x: 10, y: 20, touches: 1 });
    expect(reportedInput({ type: T, input: "touchend", n: 0 })).toEqual({
      kind: "touchend",
      touches: 0,
    });
    expect(reportedInput({ type: T, input: "key" })).toEqual({ kind: "key" });
    expect(
      reportedInput({ type: T, input: "wheel", dx: "1", dy: 2 }),
    ).toBeNull();
    expect(
      reportedInput({ type: T, input: "touchmove", x: 1, y: 2 }),
    ).toBeNull();
    expect(reportedInput({ type: T, input: "other" })).toBeNull();
    expect(reportedInput({ type: FIT_HEIGHT_MESSAGE, height: 1 })).toBeNull();
    expect(reportedInput(null)).toBeNull();
  });
  test("a runaway delta is clamped", () => {
    expect(reportedInput({ type: T, input: "wheel", dx: 0, dy: 1e12 })).toEqual(
      { kind: "wheel", deltaX: 0, deltaY: 100_000 },
    );
  });
});
