import { describe, expect, test } from "bun:test";
import {
  cardIdKind,
  type CardId,
} from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import {
  REASK_MAX_GAP,
  REASK_MIN_GAP,
  reaskGap,
  roundState,
  type LoggedAnswer,
} from "./queue";
import type { Answer } from "./scheduler";

const card = (_n: string): CardId => cardIdKind.mint();
const [a, b, c, d, e, f] = ["a", "b", "c", "d", "e", "f"].map(card) as [
  CardId,
  CardId,
  CardId,
  CardId,
  CardId,
  CardId,
];

/** Answer the head of the queue, one answer after another. */
function play(
  round: { items: CardId[]; seed: number },
  answers: Answer[],
  exists?: (id: CardId) => boolean,
): LoggedAnswer[] {
  const log: LoggedAnswer[] = [];
  for (const answer of answers) {
    const s = roundState(round, log, exists);
    log.push({ seq: s.nextSeq, cardId: s.queue[0]!, answer });
  }
  return log;
}

describe("reaskGap", () => {
  test("always 2 to 4, from the seed, and every value happens", () => {
    const seen = new Set<number>();
    for (let seed = 0; seed < 50; seed++)
      for (let seq = 0; seq < 20; seq++) {
        const g = reaskGap(seed, seq);
        expect(g).toBeGreaterThanOrEqual(REASK_MIN_GAP);
        expect(g).toBeLessThanOrEqual(REASK_MAX_GAP);
        expect(reaskGap(seed, seq)).toBe(g);
        seen.add(g);
      }
    expect([...seen].sort()).toEqual([2, 3, 4]);
  });
});

describe("roundState", () => {
  const round = { items: [a, b, c, d, e, f], seed: 7 };

  test("a fresh round asks its items in order", () => {
    const s = roundState(round, []);
    expect(s.queue).toEqual(round.items);
    expect(s.nextSeq).toBe(0);
    expect(s.done).toBe(false);
  });

  test("a missed card comes back 2 to 4 cards later and stays until right", () => {
    const log = play(round, ["wrong"]);
    const s = roundState(round, log);
    const gap = reaskGap(round.seed, 0);
    expect(s.queue.indexOf(a)).toBe(gap);
    expect(s.queue.length).toBe(6);
    expect(s.missed.has(a)).toBe(true);
    expect(s.outcomes.get(a)).toBe("missed");
    // Miss a twice, answer everything else right: the round ends on a right a.
    const all: LoggedAnswer[] = [];
    let misses = 0;
    for (;;) {
      const st = roundState(round, all);
      if (st.done) break;
      const head = st.queue[0]!;
      const answer = head === a && misses < 2 ? "wrong" : "right";
      if (answer === "wrong") misses++;
      all.push({ seq: st.nextSeq, cardId: head, answer });
    }
    expect(all.filter((x) => x.cardId === a).map((x) => x.answer)).toEqual([
      "wrong",
      "wrong",
      "right",
    ]);
    expect(all.length).toBe(8);
    const done = roundState(round, all);
    expect(done.queue).toEqual([]);
    expect(done.outcomes.get(a)).toBe("missed");
    expect(done.outcomes.get(b)).toBe("right");
  });

  test("near the end a missed card goes last", () => {
    const short = { items: [a, b], seed: 3 };
    const s = roundState(short, play(short, ["wrong"]));
    expect(s.queue).toEqual([b, a]);
    const only = { items: [a], seed: 3 };
    expect(roundState(only, play(only, ["wrong"])).queue).toEqual([a]);
  });

  test("a reload resumes exactly: the state is a function of items, seed and answers", () => {
    const log = play(round, ["wrong", "far", "wrong", "right", "right"]);
    expect(roundState(round, log)).toEqual(
      roundState(round, [...log].reverse()),
    );
    expect(roundState(round, log).nextSeq).toBe(5);
    expect(roundState(round, log).outcomes.get(b)).toBe("far");
  });

  test("another seed puts a missed card elsewhere sometimes", () => {
    const places = new Set<number>();
    for (let seed = 0; seed < 30; seed++) {
      const r = { items: round.items, seed };
      places.add(roundState(r, play(r, ["wrong"])).queue.indexOf(a));
    }
    expect(places.size).toBeGreaterThan(1);
  });

  test("an answer not for the head is refused", () => {
    expect(() =>
      roundState(round, [{ seq: 0, cardId: b, answer: "right" }]),
    ).toThrow(/was asked/);
    expect(() =>
      roundState(round, [
        { seq: 0, cardId: a, answer: "right" },
        { seq: 0, cardId: b, answer: "right" },
      ]),
    ).toThrow(/two answers/);
  });

  test("a card deleted mid-round leaves the queue without moving the others", () => {
    // a missed with gap 2 sits behind b and c; c is then deleted.
    const r = { items: [a, b, c, d], seed: 0 };
    let seed = 0;
    while (reaskGap(seed, 0) !== 2) seed++;
    const round2 = { ...r, seed };
    const before = play(round2, ["wrong", "right"]); // a wrong, b right
    expect(roundState(round2, before).queue).toEqual([c, a, d]);
    const alive = (id: CardId) => id !== c;
    expect(roundState(round2, before, alive).queue).toEqual([a, d]);
    // The next answer is for a (c is skipped), and replays the same later.
    const after = [...before, { seq: 2, cardId: a, answer: "right" as const }];
    expect(roundState(round2, after, alive).queue).toEqual([d]);
  });

  test("a card listed twice is refused", () => {
    expect(() => roundState({ items: [a, a], seed: 0 }, [])).toThrow();
  });
});
