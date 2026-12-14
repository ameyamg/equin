import { describe, expect, test } from "bun:test";
import type { VersionId } from "../../core";
import { rebuildVersion, type StoredVersion } from "./chain";
import { diffSnapshot } from "./delta";

const id = (n: number) => `ver-${n}` as VersionId;
const keyed = { cards: ["id"] };

describe("rebuildVersion", () => {
  const states = [
    { cards: [{ id: "a", t: 1 }] },
    { cards: [{ id: "a", t: 2 }] },
    {
      cards: [
        { id: "a", t: 2 },
        { id: "b", t: 1 },
      ],
    },
  ];
  const rows: StoredVersion[] = states.map((state, i) =>
    i === 0
      ? { id: id(0), bases: [], snapshot: state }
      : {
          id: id(i),
          bases: Array.from({ length: i }, (_, j) => id(j)),
          snapshot: diffSnapshot(states[i - 1], state, keyed),
        },
  );

  test("a keyframe is its snapshot; a delta is rebuilt from its bases, in any order", () => {
    expect(rebuildVersion(rows[0]!, [])).toEqual(states[0]);
    expect(rebuildVersion(rows[2]!, [rows[1]!, rows[0]!])).toEqual(states[2]);
  });

  test("a missing base throws", () => {
    expect(() => rebuildVersion(rows[2]!, [rows[0]!])).toThrow(/gone/);
    expect(() => rebuildVersion(rows[2]!, [rows[1]!])).toThrow(/gone/);
  });

  test("a version rebased onto a later keyframe still reads", () => {
    const rebased = { id: id(1), bases: [], snapshot: states[1] };
    const after = { ...rows[2]!, bases: [id(1)] };
    expect(rebuildVersion(after, [rebased])).toEqual(states[2]);
  });
});
