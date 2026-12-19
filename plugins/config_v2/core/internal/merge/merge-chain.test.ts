import { describe, expect, test } from "bun:test";
import {
  chainDecisions,
  chainMergeRecord,
  continuesMergeChain,
} from "./merge-chain";
import {
  buildMergeRecord,
  parseMergeRecord,
  recordMerges,
  type ConfigMergeRecord,
} from "./merge-record";
import type { FieldDecision } from "./deep-merge";
import type { JsonValue } from "../types";

function merge(
  id: string,
  from: string,
  to: string,
  sides: { base: JsonValue; yours: JsonValue; theirs: JsonValue },
  result: Record<string, JsonValue>,
  decisions: FieldDecision[] = [],
) {
  return buildMergeRecord({
    id,
    now: new Date(`2026-11-2${id.length}T00:00:00Z`),
    fromHash: from,
    toHash: to,
    ...sides,
    result,
    decisions,
    placements: [],
    undo: {
      override: { content: sides.yours, hash: from },
      ancestor: { content: sides.base, hash: from },
    },
  });
}

const first = merge(
  "a",
  "h0",
  "h1",
  {
    base: { prompt: "p0", mode: "x" },
    yours: { prompt: "mine", mode: "y" },
    theirs: { prompt: "p1", mode: "x" },
  },
  { prompt: "mine", mode: "y" },
  [
    {
      kind: "picked",
      cause: "both-changed",
      inUse: "yours",
      path: ["prompt"],
      base: "p0",
      yours: "mine",
      theirs: "p1",
    },
  ],
);

describe("continuesMergeChain", () => {
  test("a record nobody validated, the override still on its origin", () => {
    expect(continuesMergeChain(first, "h1")).toBe(true);
    // A conflict resolved by hand re-anchored the override.
    expect(continuesMergeChain(first, "h2")).toBe(false);
    expect(
      continuesMergeChain({ ...first, acknowledgedAt: "2026-11-26" }, "h1"),
    ).toBe(false);
    expect(
      continuesMergeChain({ ...first, undoneAt: "2026-11-26" }, "h1"),
    ).toBe(false);
  });
});

describe("chainMergeRecord", () => {
  const second = merge(
    "bb",
    "h1",
    "h2",
    {
      base: { prompt: "p1", mode: "x" },
      yours: { prompt: "mine", mode: "y" },
      theirs: { prompt: "p2", mode: "x", extra: 1 },
    },
    { prompt: "mine", mode: "y", extra: 1 },
    [
      {
        kind: "picked",
        cause: "both-changed",
        inUse: "yours",
        path: ["prompt"],
        base: "p1",
        yours: "mine",
        theirs: "p2",
      },
    ],
  );

  test("keeps the validated state and Undo's target; moves the rest to the latest", () => {
    const chained = chainMergeRecord(first, second, []);
    expect(chained.id).toBe("bb");
    expect(chained.fromHash).toBe("h0");
    expect(chained.toHash).toBe("h2");
    expect(chained.inputs).toEqual({
      base: first.inputs.base,
      yours: first.inputs.yours,
      theirs: second.inputs.theirs,
    });
    expect(chained.result).toEqual(second.result);
    expect(chained.undo).toEqual(first.undo);
    expect(recordMerges(chained).map((m) => m.id)).toEqual(["a", "bb"]);
    // One decision per path: the validated base and yours, the newest theirs.
    expect(chained.decisions).toEqual([
      {
        kind: "picked",
        cause: "both-changed",
        inUse: "yours",
        path: ["prompt"],
        base: "p0",
        yours: "mine",
        theirs: "p2",
      },
    ]);
  });

  test("a third merge chains on, and a fresh merge is the only one that may", () => {
    const third = merge(
      "ccc",
      "h2",
      "h3",
      { base: {}, yours: {}, theirs: {} },
      { prompt: "mine", mode: "y", extra: 1 },
    );
    const chained = chainMergeRecord(
      chainMergeRecord(first, second, []),
      third,
      ["mode"],
    );
    expect(recordMerges(chained).map((m) => [m.id, m.editedFields])).toEqual([
      ["a", []],
      ["bb", []],
      ["ccc", ["mode"]],
    ]);
    expect(chained.undo).toEqual(first.undo);
    expect(() => chainMergeRecord(first, chained, [])).toThrow(
      "only a fresh merge chains",
    );
  });

  test("a record written before chains reads as one merge", () => {
    const { merges: _, ...legacy } = first;
    expect(recordMerges(legacy).map((m) => m.id)).toEqual(["a"]);
    expect(
      recordMerges(chainMergeRecord(legacy, second, [])).map((m) => m.id),
    ).toEqual(["a", "bb"]);
  });
});

describe("chainDecisions", () => {
  test("a later removal replaces what an earlier merge kept, with your validated value", () => {
    expect(
      chainDecisions(
        first,
        [
          {
            kind: "removed-dropped",
            path: ["prompt"],
            yours: "edited",
            reason: "gone",
          },
        ],
        {},
      ),
    ).toEqual([
      {
        kind: "removed-dropped",
        path: ["prompt"],
        yours: "mine",
        reason: "gone",
      },
    ]);
  });

  test("a path only the latest merge decided reads base and yours from the validated state", () => {
    expect(
      chainDecisions(
        first,
        [
          {
            kind: "picked",
            cause: "both-changed",
            inUse: "yours",
            path: ["mode"],
            base: "x",
            yours: "y",
            theirs: "z",
          },
        ],
        { prompt: "p1", mode: "z" },
      ),
    ).toEqual([
      first.decisions[0]!,
      {
        kind: "picked",
        cause: "both-changed",
        inUse: "yours",
        path: ["mode"],
        base: "x",
        yours: "y",
        theirs: "z",
      },
    ]);
  });

  test("a removal drops the earlier decisions under it; a rename moves them", () => {
    const deep = {
      ...first,
      decisions: [
        {
          kind: "picked" as const,
          cause: "both-changed" as const,
          inUse: "yours" as const,
          path: ["limits", "max"],
          base: 1,
          yours: 2,
          theirs: 3,
        },
      ],
    };
    expect(
      chainDecisions(
        deep,
        [{ kind: "removed-dropped", path: ["limits"], yours: { max: 2 } }],
        {},
      ),
    ).toEqual([
      { kind: "removed-dropped", path: ["limits"], yours: { max: 2 } },
    ]);
    expect(
      chainDecisions(
        deep,
        [
          {
            kind: "removed-renamed",
            path: ["limits"],
            to: ["bounds"],
            yours: { max: 2 },
          },
        ],
        { bounds: { max: 4 } },
      ),
    ).toEqual([
      {
        kind: "picked",
        cause: "both-changed",
        inUse: "yours",
        path: ["bounds", "max"],
        base: 1,
        yours: 2,
        theirs: 4,
      },
      {
        kind: "removed-renamed",
        path: ["limits"],
        to: ["bounds"],
        yours: { max: 2 },
      },
    ]);
  });

  test("an earlier decision takes the newest default, and ends once it is yours", () => {
    expect(chainDecisions(first, [], { prompt: "p2" })).toEqual([
      {
        kind: "picked",
        cause: "both-changed",
        inUse: "yours",
        path: ["prompt"],
        base: "p0",
        yours: "mine",
        theirs: "p2",
      },
    ]);
    // Update 2 adopted the user's prompt: nothing both sides changed is left.
    expect(chainDecisions(first, [], { prompt: "mine" })).toEqual([]);
  });
});

describe("picks across a chain", () => {
  test("a pick's both value is recomputed against the newest default", () => {
    const prev = merge(
      "p",
      "h0",
      "h1",
      {
        base: { prompt: "a\nb\nc" },
        yours: { prompt: "A\nb\nc" },
        theirs: { prompt: "a\nB\nc" },
      },
      { prompt: "A\nb\nc" },
      [
        {
          kind: "picked",
          cause: "both-changed",
          path: ["prompt"],
          inUse: "yours",
          base: "a\nb\nc",
          yours: "A\nb\nc",
          theirs: "a\nB\nc",
          both: "A\nB\nc",
        },
      ],
    );
    expect(chainDecisions(prev, [], { prompt: "a\nb\nC" })).toEqual([
      {
        kind: "picked",
        cause: "both-changed",
        path: ["prompt"],
        inUse: "yours",
        base: "a\nb\nc",
        yours: "A\nb\nc",
        theirs: "a\nb\nC",
        both: "A\nb\nC",
      },
    ]);
  });
});

describe("parseMergeRecord", () => {
  test("a record an engine before deep-v5 wrote reads its yours-won as a pick", () => {
    const record = merge(
      "o",
      "h0",
      "h1",
      { base: { t: "a" }, yours: { t: "b" }, theirs: { t: "c" } },
      { t: "b" },
    );
    const legacy = {
      kind: "yours-won",
      path: ["t"],
      base: "a",
      yours: "b",
      theirs: "c",
    };
    const stored = {
      ...record,
      engine: "deep-v4",
      decisions: [legacy],
      merges: record.merges!.map((m) => ({ ...m, decisions: [legacy] })),
    };
    const parsed = parseMergeRecord(stored as unknown as JsonValue, "test");
    const picked: ConfigMergeRecord["decisions"][number] = {
      kind: "picked",
      cause: "both-changed",
      path: ["t"],
      inUse: "yours",
      base: "a",
      yours: "b",
      theirs: "c",
    };
    expect(parsed.decisions).toEqual([picked]);
    expect(parsed.merges?.[0]?.decisions).toEqual([picked]);
  });
});

describe("a pick the latest merge made again", () => {
  test("takes the latest cause and side in use (the update then removed your value)", () => {
    const prev = merge(
      "q",
      "h0",
      "h1",
      { base: { x: "b" }, yours: { x: "mine" }, theirs: { x: "t1" } },
      { x: "mine" },
      [
        {
          kind: "picked",
          cause: "both-changed",
          path: ["x"],
          inUse: "yours",
          base: "b",
          yours: "mine",
          theirs: "t1",
        },
      ],
    );
    const chained = chainDecisions(
      prev,
      [
        {
          kind: "picked",
          cause: "delete-modify",
          path: ["x"],
          inUse: "theirs",
          base: "t1",
          yours: "mine",
          theirs: undefined,
        },
      ],
      {},
    );
    expect(chained).toEqual([
      {
        kind: "picked",
        cause: "delete-modify",
        path: ["x"],
        inUse: "theirs",
        base: "b",
        yours: "mine",
        theirs: undefined,
      },
    ]);
  });

  test("an order pick's orders name rows by the key every state carries", () => {
    const prev = merge(
      "r",
      "h0",
      "h1",
      {
        base: { l: [{ label: "A" }, { label: "V" }, { label: "C" }] },
        yours: {
          l: [{ id: "v1", label: "V" }, { label: "A" }, { label: "C" }],
        },
        theirs: { l: [{ label: "A" }, { label: "C" }, { label: "V" }] },
      },
      { l: [] },
    );
    const chained = chainDecisions(
      prev,
      [
        {
          kind: "picked",
          cause: "order",
          path: ["l"],
          inUse: "yours",
          base: undefined,
          yours: undefined,
          theirs: undefined,
        },
      ],
      { l: [{ label: "A" }, { label: "C" }, { label: "V" }] },
    );
    expect(chained).toMatchObject([
      {
        cause: "order",
        base: ["label:A", "label:V", "label:C"],
        yours: ["label:V", "label:A", "label:C"],
        theirs: ["label:A", "label:C", "label:V"],
      },
    ]);
  });
});
