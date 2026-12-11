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
    log.push({ seq: s.nextSeq, cardId: s.queue[0]!, answer, amends: null });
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
      all.push({ seq: st.nextSeq, cardId: head, answer, amends: null });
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

  test("a shaky card is cleared, like a right one; its first answer rates it", () => {
    const s = roundState(round, play(round, ["shaky"]));
    expect(s.queue).toEqual([b, c, d, e, f]);
    expect(s.outcomes.get(a)).toBe("shaky");
    expect(s.cleared.map((x) => [x.cardId, x.answer])).toEqual([[a, "shaky"]]);
    expect(s.ratedBy.get(a)).toBe(0);
  });

  test("the rating answer moves with a change of it, not with the answers after a miss", () => {
    const log = play(round, ["wrong"]);
    let s = roundState(round, log);
    expect(s.ratedBy.get(a)).toBe(0);
    // Answer until a comes back, then right: the rating stays the miss.
    while (s.queue[0] !== a) {
      log.push({
        seq: s.nextSeq,
        cardId: s.queue[0]!,
        answer: "right",
        amends: null,
      });
      s = roundState(round, log);
    }
    log.push({ seq: s.nextSeq, cardId: a, answer: "right", amends: null });
    s = roundState(round, log);
    expect(s.ratedBy.get(a)).toBe(0);
    // b's first answer, changed: the change rates it now.
    const bSeq = s.ratedBy.get(b)!;
    log.push({ seq: s.nextSeq, cardId: b, answer: "shaky", amends: bSeq });
    s = roundState(round, log);
    expect(s.ratedBy.get(b)).toBe(log.at(-1)!.seq);
    expect(s.outcomes.get(b)).toBe("shaky");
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
      roundState(round, [{ seq: 0, cardId: b, answer: "right", amends: null }]),
    ).toThrow(/was asked/);
    expect(() =>
      roundState(round, [
        { seq: 0, cardId: a, answer: "right", amends: null },
        { seq: 0, cardId: b, answer: "right", amends: null },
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
    const after = [
      ...before,
      { seq: 2, cardId: a, answer: "right" as const, amends: null },
    ];
    expect(roundState(round2, after, alive).queue).toEqual([d]);
  });

  test("a card listed twice is refused", () => {
    expect(() => roundState({ items: [a, a], seed: 0 }, [])).toThrow();
  });
});

describe("roundState: changing a past answer", () => {
  const round = { items: [a, b, c, d, e, f], seed: 7 };

  test("cleared lists the cards cleared, in order, with whether they took two tries", () => {
    const s = roundState(round, play(round, ["right", "wrong", "far"]));
    expect(s.cleared).toEqual([
      { cardId: a, seq: 0, answer: "right", again: false },
      { cardId: c, seq: 2, answer: "far", again: false },
    ]);
  });

  test("right → not soon keeps the card's place and the queue", () => {
    const log = play(round, ["right", "right"]);
    const before = roundState(round, log);
    const s = roundState(round, [
      ...log,
      { seq: 2, cardId: a, answer: "far", amends: 0 },
    ]);
    expect(s.queue).toEqual(before.queue);
    expect(s.nextSeq).toBe(3);
    expect(s.cleared.map((x) => [x.cardId, x.seq, x.answer])).toEqual([
      [a, 2, "far"],
      [b, 1, "right"],
    ]);
    expect(s.outcomes.get(a)).toBe("far");
  });

  test("→ wrong sends the card back into the round, missed", () => {
    const log = play(round, ["right", "right"]);
    const s = roundState(round, [
      ...log,
      { seq: 2, cardId: a, answer: "wrong", amends: 0 },
    ]);
    expect(s.cleared.map((x) => x.cardId)).toEqual([b]);
    expect(s.missed.has(a)).toBe(true);
    expect(s.outcomes.get(a)).toBe("missed");
    expect(s.queue.indexOf(a)).toBe(reaskGap(round.seed, 2));
    // Cleared again, it takes the next place and counts as a second try.
    const changed: LoggedAnswer[] = [
      ...log,
      { seq: 2, cardId: a, answer: "wrong", amends: 0 },
    ];
    while (!changed.slice(3).some((x) => x.cardId === a)) {
      const st = roundState(round, changed);
      changed.push({
        seq: st.nextSeq,
        cardId: st.queue[0]!,
        answer: "right",
        amends: null,
      });
    }
    const after = roundState(round, changed);
    expect(after.cleared.at(-1)).toMatchObject({ cardId: a, again: true });
  });

  test("a change must name the card's clearing answer as it stands", () => {
    const log = play(round, ["right", "wrong"]);
    // b's answer at 1 was wrong: not a clearing answer.
    expect(() =>
      roundState(round, [
        ...log,
        { seq: 2, cardId: b, answer: "right", amends: 1 },
      ]),
    ).toThrow();
    // Changed once (now at 2), the old seq no longer counts.
    const changed = [
      ...log,
      { seq: 2, cardId: a, answer: "far" as const, amends: 0 },
    ];
    expect(() =>
      roundState(round, [
        ...changed,
        { seq: 3, cardId: a, answer: "right", amends: 0 },
      ]),
    ).toThrow();
    expect(
      roundState(round, [
        ...changed,
        { seq: 3, cardId: a, answer: "right", amends: 2 },
      ]).cleared[0],
    ).toMatchObject({ cardId: a, seq: 3, answer: "right" });
  });
});
