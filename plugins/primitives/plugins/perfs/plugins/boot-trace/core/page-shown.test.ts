import { describe, expect, test } from "bun:test";
import {
  pageShown,
  prerenderShownAtMs,
  shownForMs,
  waitedForMs,
  type PageShownRecords,
} from "./page-shown";

const base: PageShownRecords = {
  prerendering: false,
  activationStartMs: 0,
  visibilityTimed: false,
  visibilityEntries: [],
  recordedFirstHidden: null,
  hiddenNow: false,
  nowMs: 10_000,
};

describe("pageShown", () => {
  test("no record of a hide: shown throughout", () => {
    expect(pageShown(base)).toEqual({ kind: "shown", fromMs: 0 });
    expect(
      pageShown({
        ...base,
        visibilityEntries: [{ name: "visible", startTime: 0 }],
      }),
    ).toEqual({ kind: "shown", fromMs: 0 });
  });

  test("a later hidden entry counts, not only the first one", () => {
    expect(
      pageShown({
        ...base,
        visibilityEntries: [
          { name: "visible", startTime: 0 },
          { name: "hidden", startTime: 1_200 },
          { name: "visible", startTime: 240_000 },
        ],
      }),
    ).toEqual({ kind: "hidden", fromMs: 0, atMs: 1_200 });
  });

  test("the earliest of every record wins", () => {
    expect(
      pageShown({
        ...base,
        visibilityTimed: true,
        visibilityEntries: [{ name: "hidden", startTime: 900 }],
        recordedFirstHidden: { atMs: 700, seenVisible: true },
        hiddenNow: true,
      }),
    ).toEqual({ kind: "hidden", fromMs: 0, atMs: 700 });
    expect(pageShown({ ...base, hiddenNow: true })).toEqual({
      kind: "hidden",
      fromMs: 0,
      atMs: 10_000,
    });
  });

  test("a hide the shell saw after seeing the page visible counts from then", () => {
    expect(
      pageShown({
        ...base,
        recordedFirstHidden: { atMs: 4_000, seenVisible: true },
        hiddenNow: true,
      }),
    ).toEqual({ kind: "hidden", fromMs: 0, atMs: 4_000 });
  });

  // report-1796498138-4w0zgm: Safari parsed three background tabs' documents
  // ~87 s after their navigations; the shell found each hidden at its first
  // look, and the page was taken as visible until then.
  test("found hidden at the shell's first look, nothing timing visibility: opened in the background", () => {
    const shown = pageShown({
      ...base,
      recordedFirstHidden: { atMs: 86_717, seenVisible: false },
      hiddenNow: true,
      nowMs: 87_000,
    });
    expect(shown).toEqual({ kind: "hidden", fromMs: 0, atMs: 0 });
    expect(shownForMs(shown)).toBe(0);
  });

  test("found hidden at the first look where Chromium's entries time visibility: the entries say when", () => {
    expect(
      pageShown({
        ...base,
        visibilityTimed: true,
        visibilityEntries: [
          { name: "visible", startTime: 0 },
          { name: "hidden", startTime: 5_000 },
        ],
        recordedFirstHidden: { atMs: 6_000, seenVisible: false },
        hiddenNow: true,
      }),
    ).toEqual({ kind: "hidden", fromMs: 0, atMs: 5_000 });
  });

  test("still prerendering: not shown yet, nothing waited for", () => {
    const shown = pageShown({ ...base, prerendering: true, hiddenNow: true });
    expect(shown).toEqual({ kind: "not-shown-yet" });
    expect(waitedForMs(shown, 400)).toBeNull();
    expect(shownForMs(shown)).toBeNull();
    expect(prerenderShownAtMs(shown)).toBeNull();
  });

  test("an activated prerender is shown from its activation; earlier hides are the prerender's", () => {
    const shown = pageShown({
      ...base,
      activationStartMs: 2_000,
      visibilityEntries: [
        { name: "hidden", startTime: 0 },
        { name: "visible", startTime: 2_000 },
      ],
      visibilityTimed: true,
      recordedFirstHidden: { atMs: 3, seenVisible: false },
    });
    expect(shown).toEqual({ kind: "shown", fromMs: 2_000 });
    expect(prerenderShownAtMs(shown)).toBe(2_000);
    // Reached while prerendering: no wait. Reached after: from the activation.
    expect(waitedForMs(shown, 1_500)).toBe(0);
    expect(waitedForMs(shown, 9_000)).toBe(7_000);
  });

  test("an activated prerender hidden later", () => {
    const shown = pageShown({
      ...base,
      activationStartMs: 2_000,
      visibilityEntries: [
        { name: "hidden", startTime: 0 },
        { name: "visible", startTime: 2_000 },
        { name: "hidden", startTime: 6_000 },
      ],
    });
    expect(shown).toEqual({ kind: "hidden", fromMs: 2_000, atMs: 6_000 });
    expect(shownForMs(shown)).toBe(4_000);
    expect(waitedForMs(shown, 5_000)).toBe(3_000);
    expect(waitedForMs(shown, 6_000)).toBeNull();
  });

  test("waitedForMs on a page shown from its start", () => {
    expect(waitedForMs({ kind: "shown", fromMs: 0 }, null)).toBeNull();
    expect(waitedForMs({ kind: "shown", fromMs: 0 }, 900)).toBe(900);
    const hidden = { kind: "hidden", fromMs: 0, atMs: 500 } as const;
    expect(waitedForMs(hidden, 400)).toBe(400);
    expect(waitedForMs(hidden, 900)).toBeNull();
    expect(shownForMs(hidden)).toBe(500);
    expect(prerenderShownAtMs(hidden)).toBeNull();
  });
});
