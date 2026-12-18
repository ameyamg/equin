import { describe, expect, test } from "bun:test";
import {
  FIT_INPUT_MESSAGE,
  FIT_HEIGHT_MESSAGE,
  FIT_LINE_HIDE_MESSAGE,
  FIT_MAX_HEIGHT,
  fitDocument,
  mintNonce,
  reportedInput,
  reportedFit,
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

/**
 * Runs the reporter `fitDocument` writes against a document stub: the root
 * `height` px tall, `readyState` as given, laid out (`innerWidth` > 0).
 * Returns what it posted to the parent and the document's events, to fire.
 */
function runReporter(state: { readyState: string; height: number }) {
  const doc = fitDocument("<p>x</p>", "n");
  const script = doc.slice(
    doc.indexOf('<script nonce="n">') + '<script nonce="n">'.length,
    doc.indexOf("</script>"),
  );
  const posted: unknown[] = [];
  const listeners = new Map<string, (() => void)[]>();
  const document = {
    get readyState() {
      return state.readyState;
    },
    documentElement: {
      getBoundingClientRect: () => ({ top: 0, height: state.height }),
    },
  };
  new Function(
    "document",
    "innerWidth",
    "parent",
    "ResizeObserver",
    "addEventListener",
    script,
  )(
    document,
    800,
    { postMessage: (m: unknown) => posted.push(m) },
    class {
      observe() {}
    },
    (type: string, fn: () => void) =>
      listeners.set(type, [...(listeners.get(type) ?? []), fn]),
  );
  const fire = (type: string) => {
    for (const fn of listeners.get(type) ?? []) fn();
  };
  return { posted, fire };
}

describe("fitDocument's reporter", () => {
  test("posts no height while the document is parsing: the root measures a document with no body yet", () => {
    // Run as the document's first script, before the body exists: a
    // posted ~0 px read as the frame's size, and a swap towards the frame
    // shrank to it first (task-1797551499-4s1a4k).
    const state = { readyState: "loading", height: 0 };
    const { posted, fire } = runReporter(state);
    expect(posted).toEqual([]);
    state.readyState = "interactive";
    state.height = 24;
    fire("DOMContentLoaded");
    expect(posted).toEqual([
      { type: FIT_HEIGHT_MESSAGE, height: 24, line: null },
    ]);
  });

  test("a document already parsed posts at once", () => {
    const { posted } = runReporter({ readyState: "complete", height: 30 });
    expect(posted).toEqual([
      { type: FIT_HEIGHT_MESSAGE, height: 30, line: null },
    ]);
  });
});

describe("fitDocument's marked line", () => {
  test("a nonce'd marker where the line starts, read by the reporter", () => {
    const html = "<p>reply</p><blockquote>quoted</blockquote>";
    const doc = fitDocument(html, "N0nce", html.indexOf("<blockquote"));
    expect(doc).toContain(
      `<p>reply</p><template data-equin-fit-line="N0nce"></template><blockquote>`,
    );
    // The next element laid out in document order, not the next sibling.
    expect(doc).toContain("createTreeWalker");
    expect(doc).toContain("getClientRects");
  });

  test("what follows the line is hidden on the parent's word, in the root's layer", () => {
    const doc = fitDocument("<p>a</p><blockquote>q</blockquote>", "n", 8);
    expect(doc).toContain(FIT_LINE_HIDE_MESSAGE);
    expect(doc).toContain("e.source!==parent");
    expect(doc).toContain(
      "[data-equin-fit-after]{visibility:hidden!important}",
    );
  });

  test("no line asked: no marker, the reporter reports none", () => {
    const doc = fitDocument("<p>x</p>", "n");
    expect(doc).not.toContain("<template");
    expect(doc).toContain("var l=null");
  });

  test("a line outside the markup throws", () => {
    expect(() => fitDocument("<p>x</p>", "n", 99)).toThrow();
    expect(() => fitDocument("<p>x</p>", "n", -1)).toThrow();
  });
});

describe("reportedFit", () => {
  const T = FIT_HEIGHT_MESSAGE;
  test("reads the reporter's message only", () => {
    expect(reportedFit({ type: T, height: 12.2 })).toEqual({
      height: 13,
      line: null,
    });
    expect(reportedFit({ type: T, height: 12.2, line: null })).toEqual({
      height: 13,
      line: null,
    });
    expect(reportedFit({ type: "other", height: 12 })).toBeNull();
    expect(reportedFit({ type: T, height: "1" })).toBeNull();
    expect(reportedFit({ type: T, height: -1 })).toBeNull();
    expect(reportedFit(null)).toBeNull();
    expect(reportedFit({ type: T, height: FIT_MAX_HEIGHT * 2 })).toEqual({
      height: FIT_MAX_HEIGHT,
      line: null,
    });
  });

  test("the line, clamped to the document", () => {
    expect(reportedFit({ type: T, height: 400, line: 111.7 })).toEqual({
      height: 400,
      line: 111,
    });
    expect(reportedFit({ type: T, height: 400, line: 900 })).toEqual({
      height: 400,
      line: 400,
    });
    expect(reportedFit({ type: T, height: 400, line: -5 })).toEqual({
      height: 400,
      line: 0,
    });
    expect(reportedFit({ type: T, height: 400, line: "1" })).toBeNull();
    expect(reportedFit({ type: T, height: 400, line: -1 })).toEqual({
      height: 400,
      line: "none",
    });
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
