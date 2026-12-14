import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type AppPath,
  asAppPath,
} from "@plugins/infra/plugins/host-fs/plugins/user-path/core";
import type { GateResult } from "../../core/internal/compare";
import type { Gates } from "./gates";
import { runUpgrade, type UpgradeJournal } from "./runner";
import type {
  Cooldown,
  Move,
  Outdated,
  Updater,
} from "../../core/internal/updater";
import type { Hold } from "@plugins/infra/plugins/deps/plugins/hold/core";

let root: AppPath;
let syncs: string[];
/** What the run's journal holds: the bytes recorded, or null once cleared. */
let journaled: Map<string, string | null> | null;
let journalEvents: string[];
const journal: UpgradeJournal = {
  record: (saved, updaters) => {
    journaled = new Map(saved);
    journalEvents.push(`record ${updaters.join(",")}`);
  },
  clear: () => {
    journaled = null;
    journalEvents.push("clear");
  },
};
beforeEach(() => {
  syncs = [];
  journaled = null;
  journalEvents = [];
  root = asAppPath(mkdtempSync(join(tmpdir(), "deps-runner-")));
  writeFileSync(join(root, "fake.lock"), "pkg = 1\n");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const outdatedOf = (moves: readonly Move[]): Outdated[] =>
  moves.map((m) => ({ name: m.name, current: m.from, latest: m.to }));

/** An updater that moves `pkg` in `fake.lock` from 1 to 2 (or nothing). */
function fakeUpdater(moves: Move[], holds: readonly Hold[] = []): Updater {
  return {
    id: "fake",
    description: "a test updater",
    files: async () => ["fake.lock"],
    detect: async () => outdatedOf(moves),
    plan: async () => ({ moves, outdated: outdatedOf(moves) }),
    apply: async (r, planned) => {
      for (const m of planned)
        writeFileSync(join(r, "fake.lock"), `${m.name} = ${m.to}\n`);
    },
    sync: async () => {
      syncs.push("fake");
    },
    smoke: async () => [{ name: "fake smoke", argv: ["true"], timeoutMs: 1 }],
    holds: { file: "fake.ts", read: async () => holds },
  };
}

const PKG: Move = { name: "pkg", from: "1", to: "2" };
const PKG_MOVE: Move[] = [PKG];

/**
 * Gates answering from the lock's content: `before` while it says 1, `after`
 * once moved. `retry` — the targeted mode — answers `retried` once moved and
 * `baselineRetried` before, when given, else the same as the suites.
 */
function fakeGates(opts: {
  before: GateResult[];
  after: GateResult[];
  retried?: GateResult[];
  baselineRetried?: GateResult[];
}): Gates & { calls: string[] } {
  const calls: string[] = [];
  const moved = () =>
    readFileSync(join(root, "fake.lock"), "utf8").includes("= 2");
  return {
    calls,
    all: async () => {
      calls.push(moved() ? "candidate" : "baseline");
      return moved() ? opts.after : opts.before;
    },
    retry: async () => {
      calls.push(moved() ? "retry" : "baseline retry");
      return moved()
        ? (opts.retried ?? opts.after)
        : (opts.baselineRetried ?? opts.before);
    },
  };
}

const clean: GateResult[] = [
  { gate: "checks", failures: [] },
  { gate: "tests", failures: [] },
];

async function run(updater: Updater, gates: Gates) {
  return runUpgrade({
    selection: [{ updater }],
    root,
    receiptPath: join(root, "receipt.json"),
    gates,
    log: () => {},
    cooldown: "honour",
    depSmokes: async () => [],
    journal,
  });
}

describe("runUpgrade verdicts", () => {
  test("current: nothing to move, no gate runs", async () => {
    const gates = fakeGates({ before: clean, after: clean });
    const receipt = await run(fakeUpdater([]), gates);
    expect(receipt.verdict).toBe("current");
    expect(gates.calls).toEqual([]);
  });

  test("waiting: nothing to move, but a newer release waits — listed, not 'current'", async () => {
    const cooling: Outdated = {
      name: "pkg",
      current: "1",
      latest: "2",
      waiting: {
        kind: "awaiting",
        on: { kind: "cooldown", of: ["pkg"], until: "2026-11-12T15:59:03Z" },
      },
    };
    const lines: string[] = [];
    const gates = fakeGates({ before: clean, after: clean });
    const receipt = await runUpgrade({
      selection: [
        {
          updater: {
            ...fakeUpdater([]),
            plan: async () => ({ moves: [], outdated: [cooling] }),
          },
        },
      ],
      root,
      receiptPath: join(root, "receipt.json"),
      gates,
      log: (l) => lines.push(l),
      cooldown: "honour",
      depSmokes: async () => [],
      journal,
    });
    expect(receipt.verdict).toBe("waiting");
    expect(receipt.waiting).toEqual([{ updater: "fake", ...cooling }]);
    expect(gates.calls).toEqual([]);
    const out = lines.join("\n");
    expect(out).toContain(
      "pkg 1 → 2 — WAITING for the cooldown of pkg (moves by itself after 2026-11-12)",
    );
    expect(out).toContain("--skip-cooldown");
    expect(out).not.toContain("everything is on its latest release");
  });

  test("a release the run moves is not also listed as waiting", async () => {
    const gates = fakeGates({ before: clean, after: clean });
    const receipt = await run(
      {
        ...fakeUpdater(PKG_MOVE),
        plan: async () => ({
          moves: PKG_MOVE,
          outdated: [
          {
            name: "pkg",
            current: "1",
            latest: "2",
            waiting: {
              kind: "awaiting",
              on: {
                kind: "cooldown",
                of: ["pkg"],
                until: "2026-11-12T00:00:00Z",
              },
            },
          },
          ],
        }),
      },
      gates,
    );
    expect(receipt.verdict).toBe("upgraded");
    expect(receipt.waiting).toEqual([]);
  });

  test("--skip-cooldown reaches the updater's plan and apply, and the receipt", async () => {
    const seen: Cooldown[] = [];
    const base = fakeUpdater(PKG_MOVE);
    const gates = fakeGates({ before: clean, after: clean });
    const receipt = await runUpgrade({
      selection: [
        {
          updater: {
            ...base,
            plan: async (r, opts) => {
              seen.push(opts.cooldown);
              return base.plan(r, opts);
            },
            apply: async (r, moves, log, cooldown) => {
              seen.push(cooldown);
              return base.apply(r, moves, log, cooldown);
            },
          },
        },
      ],
      root,
      receiptPath: join(root, "receipt.json"),
      gates,
      log: () => {},
      cooldown: "skip",
      depSmokes: async () => [],
      journal,
    });
    expect(receipt.verdict).toBe("upgraded");
    expect(receipt.cooldown).toBe("skip");
    expect(seen).toEqual(["skip", "skip"]);
  });

  test("upgraded: the lock moves and stays moved", async () => {
    const gates = fakeGates({ before: clean, after: clean });
    const receipt = await run(fakeUpdater(PKG_MOVE), gates);
    expect(receipt.verdict).toBe("upgraded");
    expect(gates.calls).toEqual(["baseline", "candidate"]);
    expect(readFileSync(join(root, "fake.lock"), "utf8")).toBe("pkg = 2\n");
    const onDisk = JSON.parse(readFileSync(join(root, "receipt.json"), "utf8"));
    expect(onDisk.verdict).toBe("upgraded");
    expect(onDisk.moves).toEqual([{ updater: "fake", ...PKG }]);
  });

  test("regressed: a failure only the candidate has, twice, puts the lock back", async () => {
    const broken = [
      { gate: "checks", failures: ["type-check"] },
      { gate: "tests", failures: [] },
    ];
    const gates = fakeGates({ before: clean, after: broken });
    const receipt = await run(fakeUpdater(PKG_MOVE), gates);
    expect(receipt.verdict).toBe("regressed");
    expect(receipt.regressions).toEqual([
      { gate: "checks", failures: ["type-check"] },
    ]);
    expect(gates.calls).toEqual([
      "baseline",
      "candidate",
      "retry",
      "baseline retry",
    ]);
    expect(readFileSync(join(root, "fake.lock"), "utf8")).toBe("pkg = 1\n");
    expect(receipt.culprits).toEqual([
      {
        moves: [{ updater: "fake", ...PKG }],
        regressions: [{ gate: "checks", failures: ["type-check"] }],
      },
    ]);
    expect(receipt.landed).toEqual([]);
    // Once to run the baseline the retry's way, once to put it back.
    expect(syncs).toEqual(["fake", "fake"]);
  });

  test("a file already failing on the baseline witnesses nothing, whichever of its cases fail in which mode", async () => {
    // health-report.test.tsx, 2026-11-23: a different handful of its cases
    // failed each run — in-suite and alone, on the baseline too.
    const gates = fakeGates({
      before: [
        { gate: "tests", failures: ["hr.test.tsx > a", "hr.test.tsx > b"] },
      ],
      after: [{ gate: "tests", failures: ["hr.test.tsx > c"] }],
      retried: [
        { gate: "tests", failures: ["hr.test.tsx > c", "hr.test.tsx > d"] },
      ],
    });
    const receipt = await run(fakeUpdater(PKG_MOVE), gates);
    expect(receipt.verdict).toBe("upgraded");
    expect(receipt.regressions).toEqual([]);
    expect(gates.calls).toEqual(["baseline", "candidate"]);
  });

  test("a failure only the targeted mode has, on the baseline too, is not blamed on the move", async () => {
    // Passes in-suite on the baseline, fails in-suite on the candidate (once,
    // by chance), and fails ALONE whatever the releases.
    const alone = [
      { gate: "tests", failures: ["solo.test.ts > needs a sibling"] },
    ];
    const gates = fakeGates({
      before: clean,
      after: alone,
      retried: alone,
      baselineRetried: alone,
    });
    const receipt = await run(fakeUpdater(PKG_MOVE), gates);
    expect(receipt.verdict).toBe("upgraded");
    expect(receipt.regressions).toEqual([]);
    expect(gates.calls).toEqual([
      "baseline",
      "candidate",
      "retry",
      "baseline retry",
    ]);
    // Judged on the baseline, then the move put back on the tree.
    expect(readFileSync(join(root, "fake.lock"), "utf8")).toBe("pkg = 2\n");
  });

  test("a flaky candidate failure that passes on retry is not a regression", async () => {
    const gates = fakeGates({
      before: clean,
      after: [{ gate: "tests", failures: ["a.test.ts > flaky"] }],
      retried: [{ gate: "tests", failures: [] }],
    });
    const receipt = await run(fakeUpdater(PKG_MOVE), gates);
    expect(receipt.verdict).toBe("upgraded");
    expect(receipt.regressions).toEqual([]);
  });

  test("a failure the baseline already had is not blamed on the move", async () => {
    const alreadyBroken = [{ gate: "checks", failures: ["eslint"] }];
    const gates = fakeGates({ before: alreadyBroken, after: alreadyBroken });
    const receipt = await run(fakeUpdater(PKG_MOVE), gates);
    expect(receipt.verdict).toBe("upgraded");
    expect(gates.calls).toEqual(["baseline", "candidate"]);
  });

  test("a gate that throws after the move aborts: the lock is put back and synced, the receipt says why", async () => {
    const gates: Gates = {
      all: async () => {
        if (readFileSync(join(root, "fake.lock"), "utf8").includes("= 2"))
          throw new Error("check runner crashed");
        return clean;
      },
      retry: async () => clean,
    };
    const receipt = await run(fakeUpdater(PKG_MOVE), gates);
    expect(receipt.verdict).toBe("aborted");
    expect(receipt.error).toContain("check runner crashed");
    expect(receipt.finishedAt).not.toBeNull();
    expect(readFileSync(join(root, "fake.lock"), "utf8")).toBe("pkg = 1\n");
    expect(syncs).toEqual(["fake"]);
    const onDisk = JSON.parse(readFileSync(join(root, "receipt.json"), "utf8"));
    expect(onDisk.verdict).toBe("aborted");
  });

  test("the journal holds the bytes before the first move, and is cleared once the moves land", async () => {
    let atApply: Map<string, string | null> | null = null;
    const updater: Updater = {
      ...fakeUpdater(PKG_MOVE),
      apply: async (r, planned, log, cooldown) => {
        atApply ??= journaled === null ? null : new Map(journaled);
        await fakeUpdater(PKG_MOVE).apply(r, planned, log, cooldown);
      },
    };
    const receipt = await run(
      updater,
      fakeGates({ before: clean, after: clean }),
    );
    expect(receipt.verdict).toBe("upgraded");
    expect(atApply).not.toBeNull();
    expect(atApply!.get("fake.lock")).toBe("pkg = 1\n");
    expect(journalEvents).toEqual(["record fake", "clear"]);
  });

  test("a regressed run clears the journal once the files are back", async () => {
    const receipt = await run(
      fakeUpdater(PKG_MOVE),
      fakeGates({
        before: clean,
        after: [{ gate: "tests", failures: ["a > b"] }],
      }),
    );
    expect(receipt.verdict).toBe("regressed");
    expect(journaled).toBeNull();
    expect(journalEvents.at(-1)).toBe("clear");
  });

  test("a put-back that fails keeps the journal, so the files are put back later", async () => {
    const updater: Updater = {
      ...fakeUpdater(PKG_MOVE),
      sync: async () => {
        throw new Error("bun install failed");
      },
    };
    const gates: Gates = {
      all: async () => {
        if (readFileSync(join(root, "fake.lock"), "utf8").includes("= 2"))
          throw new Error("check runner crashed");
        return clean;
      },
      retry: async () => clean,
    };
    const receipt = await run(updater, gates);
    expect(receipt.verdict).toBe("aborted");
    expect(receipt.error).toContain("Putting the files back failed too");
    expect(journaled?.get("fake.lock")).toBe("pkg = 1\n");
  });

  test("a throw before the move aborts without touching anything", async () => {
    const updater: Updater = {
      ...fakeUpdater(PKG_MOVE),
      plan: async () => {
        throw new Error("registry unreachable");
      },
    };
    const gates = fakeGates({ before: clean, after: clean });
    const receipt = await run(updater, gates);
    expect(receipt.verdict).toBe("aborted");
    expect(receipt.error).toContain("registry unreachable");
    expect(gates.calls).toEqual([]);
    expect(syncs).toEqual([]);
  });

  test("a hold set past its bound aborts before anything is planned", async () => {
    let planned = false;
    const updater: Updater = {
      ...fakeUpdater(PKG_MOVE, [
        { names: ["pkg"], version: "2", reason: "r", reviewBy: "2999-01-01" },
      ]),
      plan: async () => {
        planned = true;
        return { moves: PKG_MOVE, outdated: [] };
      },
    };
    const gates = fakeGates({ before: clean, after: clean });
    const receipt = await run(updater, gates);
    expect(receipt.verdict).toBe("aborted");
    expect(receipt.error).toContain(
      "fake.ts: the hold on pkg is next reviewed 2999-01-01",
    );
    expect(planned).toBe(false);
    expect(gates.calls).toEqual([]);
  });

  test("a hold past its review date stops the run before anything is prepared or planned", async () => {
    let touched = false;
    const lapsed: Hold = {
      names: ["pkg"],
      version: "2",
      reason: "broken upstream",
      reviewBy: "2020-01-01",
    };
    const updater: Updater = {
      ...fakeUpdater(PKG_MOVE, [lapsed]),
      prepare: async () => {
        touched = true;
        return {};
      },
      plan: async () => {
        touched = true;
        return { moves: PKG_MOVE, outdated: [] };
      },
    };
    const gates = fakeGates({ before: clean, after: clean });
    const receipt = await run(updater, gates);
    expect(receipt.verdict).toBe("holds-to-review");
    expect(receipt.holdsToReview).toEqual([
      { updater: "fake", file: "fake.ts", hold: lapsed },
    ]);
    expect(touched).toBe(false);
    expect(gates.calls).toEqual([]);
    expect(readFileSync(join(root, "fake.lock"), "utf8")).toBe("pkg = 1\n");
  });

  test("an apply that crashes is a regression with a verdict, not an abort", async () => {
    const updater: Updater = {
      ...fakeUpdater(PKG_MOVE),
      apply: async (r) => {
        writeFileSync(join(r, "fake.lock"), "pkg = 2\n");
        throw new Error(
          "regen-generated failed (exit 1):\nts.ScriptTarget is undefined",
        );
      },
    };
    const gates = fakeGates({ before: clean, after: clean });
    const receipt = await run(updater, gates);
    expect(receipt.verdict).toBe("regressed");
    expect(receipt.regressions).toEqual([
      { gate: "apply", failures: ["apply: regen-generated failed (exit 1):"] },
    ]);
    // Nothing coherent to gate once apply crashed.
    expect(gates.calls).toEqual(["baseline"]);
    expect(readFileSync(join(root, "fake.lock"), "utf8")).toBe("pkg = 1\n");
    expect(syncs).toEqual(["fake"]);
  });

  test("a batch moves every updater after ONE baseline, and lands the updater that does not regress", async () => {
    writeFileSync(join(root, "other.lock"), "dep = a\n");
    const other: Updater = {
      ...fakeUpdater([]),
      id: "other",
      files: async () => ["other.lock"],
      plan: async () => ({
        moves: [{ name: "dep", from: "a", to: "b" }],
        outdated: [],
      }),
      apply: async (r) => writeFileSync(join(r, "other.lock"), "dep = b\n"),
      sync: async () => {
        syncs.push("other");
      },
      smoke: async () => [
        { name: "other smoke", argv: ["true"], timeoutMs: 1 },
      ],
    };
    const broken = [{ gate: "checks", failures: ["type-check"] }];
    const gates = fakeGates({ before: clean, after: broken });
    const receipt = await runUpgrade({
      selection: [{ updater: fakeUpdater(PKG_MOVE) }, { updater: other }],
      root,
      receiptPath: join(root, "receipt.json"),
      gates,
      log: () => {},
      cooldown: "honour",
      depSmokes: async () => [],
      journal,
    });
    expect(receipt.updaters).toEqual(["fake", "other"]);
    expect(receipt.moves.map((m) => m.updater)).toEqual(["fake", "other"]);
    expect(gates.calls.slice(0, 3)).toEqual(["baseline", "candidate", "retry"]);
    expect(receipt.verdict).toBe("partial");
    expect(receipt.culprits.map((c) => c.moves.map((m) => m.name))).toEqual([
      ["pkg"],
    ]);
    expect(receipt.landed).toEqual([
      { updater: "other", name: "dep", from: "a", to: "b" },
    ]);
    // The tree holds exactly what landed.
    expect(readFileSync(join(root, "fake.lock"), "utf8")).toBe("pkg = 1\n");
    expect(readFileSync(join(root, "other.lock"), "utf8")).toBe("dep = b\n");
  });

  test("a batch where only some updaters are outdated moves just those", async () => {
    const gates = fakeGates({ before: clean, after: clean });
    const receipt = await runUpgrade({
      selection: [
        { updater: { ...fakeUpdater([]), id: "idle" } },
        { updater: fakeUpdater(PKG_MOVE) },
      ],
      root,
      receiptPath: join(root, "receipt.json"),
      gates,
      log: () => {},
      cooldown: "honour",
      depSmokes: async () => [],
      journal,
    });
    expect(receipt.verdict).toBe("upgraded");
    expect(receipt.moves).toEqual([{ updater: "fake", ...PKG }]);
  });
});

/**
 * A lock of many packages (`name = version` lines) whose gates fail one test
 * per moved package named in `breaks` — and, with `breaksOnlyWhole`, one more
 * that fails only while EVERY move is in (seen only by the full gates).
 */
describe("runUpgrade narrows a regressed batch down", () => {
  const NAMES = ["a", "b", "c", "d", "e", "f", "g", "h"];

  function manyUpdater(moves: Move[]): Updater {
    return {
      id: "many",
      description: "a test updater of many packages",
      files: async () => ["many.lock"],
      detect: async () => [],
      plan: async () => ({ moves, outdated: [] }),
      apply: async (r, planned) => {
        const lock = readLock(r);
        for (const m of planned) lock.set(m.name, m.to);
        writeFileSync(
          join(r, "many.lock"),
          [...lock].map(([n, v]) => `${n} = ${v}\n`).join(""),
        );
      },
      sync: async () => {
        syncs.push("many");
      },
      smoke: async () => [],
      holds: { file: "many.ts", read: async () => [] },
    };
  }

  function readLock(r: string): Map<string, string> {
    return new Map(
      readFileSync(join(r, "many.lock"), "utf8")
        .trim()
        .split("\n")
        .map((l) => l.split(" = ") as [string, string]),
    );
  }

  function breakingGates(
    breaks: readonly string[],
    breaksAlso?: (lock: Map<string, string>) => string | null,
  ): Gates {
    const now = (): GateResult[] => {
      const lock = readLock(root);
      const failures = breaks
        .filter((n) => lock.get(n) === "2.0.0")
        .map((n) => `${n}.test.ts > works`);
      const extra = breaksAlso?.(lock) ?? null;
      if (extra !== null) failures.push(extra);
      return [{ gate: "tests", failures }];
    };
    return {
      all: async () => now(),
      retry: async () => now(),
    };
  }

  beforeEach(() => {
    writeFileSync(
      join(root, "many.lock"),
      NAMES.map((n) => `${n} = 1.0.0\n`).join(""),
    );
  });

  const minor = (n: string, unit?: string): Move => ({
    name: n,
    from: "1.0.0",
    to: "2.0.0",
    ...(unit === undefined ? {} : { unit }),
  });

  async function runMany(moves: Move[], gates: Gates) {
    return runUpgrade({
      selection: [{ updater: manyUpdater(moves) }],
      root,
      receiptPath: join(root, "receipt.json"),
      gates,
      log: () => {},
      cooldown: "honour",
      depSmokes: async () => [],
      journal,
    });
  }

  test("two culprits among eight: the other six land, each culprit named with what it broke", async () => {
    const receipt = await runMany(
      NAMES.map((n) => minor(n)),
      breakingGates(["c", "g"]),
    );
    expect(receipt.verdict).toBe("partial");
    expect(receipt.culprits).toEqual([
      {
        moves: [{ updater: "many", ...minor("c") }],
        regressions: [{ gate: "tests", failures: ["c.test.ts > works"] }],
      },
      {
        moves: [{ updater: "many", ...minor("g") }],
        regressions: [{ gate: "tests", failures: ["g.test.ts > works"] }],
      },
    ]);
    expect(receipt.landed.map((m) => m.name)).toEqual([
      "a",
      "b",
      "d",
      "e",
      "f",
      "h",
    ]);
    expect(receipt.untested).toEqual([]);
    const lock = readLock(root);
    expect(lock.get("c")).toBe("1.0.0");
    expect(lock.get("g")).toBe("1.0.0");
    expect(lock.get("a")).toBe("2.0.0");
    expect(receipt.probes.filter((p) => p.kind === "full")).toHaveLength(2);
  });

  test("a file that fails only alone, whatever moved, never steers the narrowing", async () => {
    // In the suites `solo` fails only on the first candidate (a flake); run
    // alone it always fails, baseline included. Only c really regresses.
    let candidates = 0;
    const lock = () => readLock(root);
    const real = (): string[] =>
      lock().get("c") === "2.0.0" ? ["c.test.ts > works"] : [];
    const gates: Gates = {
      all: async () => {
        const moved = [...lock().values()].some((v) => v === "2.0.0");
        const flake =
          moved && candidates++ === 0 ? ["solo.test.ts > needs a sibling"] : [];
        return [{ gate: "tests", failures: [...real(), ...flake] }];
      },
      retry: async (_smoke, targets) => {
        const asked = new Set(
          targets.flatMap((t) => t.failures.map((f) => f.split(" > ")[0])),
        );
        const failures = [...real(), "solo.test.ts > needs a sibling"].filter(
          (f) => asked.has(f.split(" > ")[0]),
        );
        return [{ gate: "tests", failures }];
      },
    };
    const receipt = await runMany(
      NAMES.map((n) => minor(n)),
      gates,
    );
    expect(receipt.regressions).toEqual([
      { gate: "tests", failures: ["c.test.ts > works"] },
    ]);
    expect(receipt.verdict).toBe("partial");
    expect(receipt.culprits.map((c) => c.moves.map((m) => m.name))).toEqual([
      ["c"],
    ]);
    expect(receipt.landed.map((m) => m.name)).toEqual([
      "a",
      "b",
      "d",
      "e",
      "f",
      "g",
      "h",
    ]);
    expect(readLock(root).get("c")).toBe("1.0.0");
    expect(readLock(root).get("a")).toBe("2.0.0");
  });

  test("a lockstep unit is never split: its members land or fail together", async () => {
    const receipt = await runMany(
      [minor("a", "grp"), minor("b", "grp"), minor("c"), minor("d")],
      breakingGates(["b"]),
    );
    expect(receipt.verdict).toBe("partial");
    expect(receipt.culprits.map((c) => c.moves.map((m) => m.name))).toEqual([
      ["a", "b"],
    ]);
    expect(receipt.landed.map((m) => m.name)).toEqual(["c", "d"]);
    // Probes name units, and the group is one unit: never "many:a" alone.
    for (const p of receipt.probes)
      expect(p.units.some((u) => u === "many:a" || u === "many:b")).toBe(false);
  });

  test("a failure only the full gates see narrows again in a second round", async () => {
    // `h.test.ts > interop` fails while both e and f are in — the first round
    // targets only c's failure, so its kept set still holds e and f.
    const receipt = await runMany(
      NAMES.map((n) => minor(n)),
      breakingGates(["c"], (lock) =>
        lock.get("e") === "2.0.0" &&
        lock.get("f") === "2.0.0" &&
        lock.get("c") === "1.0.0"
          ? "h.test.ts > interop"
          : null,
      ),
    );
    expect(receipt.verdict).toBe("partial");
    expect(receipt.probes.filter((p) => p.kind === "full").length).toBe(3);
    const culprits = receipt.culprits.flatMap((c) =>
      c.moves.map((m) => m.name),
    );
    // Round 2 keeps a,b,d,e and finds f the one that breaks with e.
    expect(culprits).toEqual(["c", "f"]);
    const lock = readLock(root);
    expect(lock.get("e") === "2.0.0" && lock.get("f") === "2.0.0").toBe(false);
  });

  test("every unit regressing lands nothing: put back and synced", async () => {
    const receipt = await runMany(
      ["a", "b"].map((n) => minor(n)),
      breakingGates(["a", "b"]),
    );
    expect(receipt.verdict).toBe("regressed");
    expect(receipt.landed).toEqual([]);
    expect(receipt.culprits).toHaveLength(2);
    expect(readLock(root).get("a")).toBe("1.0.0");
    expect(syncs.at(-1)).toBe("many");
  });
});
