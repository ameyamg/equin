/**
 * The facts → context step, pure: the live value's followed rows and the SQL
 * read (`readAttemptFacts`) are two producers of ONE `AttemptFacts`, and the
 * measurement's context is a function of the facts alone — so the two paths
 * measure the same thing for the same database state. No git, no database:
 * the git half is `measure.test.ts`'s.
 */
import { describe, expect, test } from "bun:test";
import { attemptBranchRef } from "@plugins/infra/plugins/worktree/core";
import type { Standing } from "../../core/standing";
import {
  attemptFactsFrom,
  contextFrom,
  decideOverCommitted,
  type AttemptFacts,
} from "./work";

const ATTEMPT = "att-1-abc";
const CREATED = new Date("2026-10-01T12:00:00.000Z");

/** The attempt as its followed lookup row carries it (`attemptWorkspaces`). */
const followedAttempt = {
  id: ATTEMPT,
  workspace: { kind: "worktree" as const },
  worktreePath: "/wt/a",
  createdAt: CREATED,
};

describe("attempt facts", () => {
  test("the followed rows and the SQL read give one context", () => {
    // The follows: the conversation set in `createdAt` order, the push ids,
    // the delivery row — the rows as their collections carry them.
    const convRows = [
      { id: "conv-b", attemptId: ATTEMPT, createdAt: CREATED },
      { id: "conv-a", attemptId: ATTEMPT, createdAt: CREATED },
    ];
    const pushRows = [
      { id: "p1", attemptId: ATTEMPT, createdAt: CREATED },
      { id: "p2", attemptId: ATTEMPT, createdAt: CREATED },
    ];
    const fromFollows = attemptFactsFrom({
      attempt: [followedAttempt],
      convIds: convRows,
      pushIds: pushRows,
      delivery: [],
    });
    // The SQL read of the same state: the whole attempt row (every column),
    // the conversation ids in whatever order Postgres returns them.
    const attemptRow = {
      ...followedAttempt,
      taskId: "task-1",
      updatedAt: new Date(),
    };
    const fromSql: AttemptFacts = {
      attempt: attemptRow,
      convIds: ["conv-a", "conv-b"],
      ledgerPushes: 2,
      delivered: false,
    };
    expect(contextFrom(ATTEMPT, fromFollows)).toEqual(
      contextFrom(ATTEMPT, fromSql),
    );
    expect(contextFrom(ATTEMPT, fromFollows)).toEqual({
      kind: "ok",
      ctx: {
        workspace: { kind: "worktree" },
        worktreePath: "/wt/a",
        branchRef: attemptBranchRef(ATTEMPT),
        landed: {
          convIds: ["conv-a", "conv-b"],
          since: new Date(CREATED.getTime() - 60 * 60 * 1000),
        },
        ledgerPushes: 2,
        delivered: false,
      },
    });
  });

  test("a gone attempt is unmeasurable, whatever else was read", () => {
    const facts = attemptFactsFrom({
      attempt: [],
      convIds: [],
      pushIds: [],
      delivery: [],
    });
    expect(contextFrom(ATTEMPT, facts)).toEqual({
      kind: "unmeasurable",
      reason: "attempt no longer exists",
    });
  });

  test("a scratch attempt's standing is its delivery row", () => {
    const scratch = {
      ...followedAttempt,
      workspace: { kind: "scratch" as const, profile: "p", input: null },
      worktreePath: null,
    };
    const delivered = attemptFactsFrom({
      attempt: [scratch],
      convIds: [],
      pushIds: [],
      delivery: [{ basis: "scratch" }],
    });
    expect(contextFrom(ATTEMPT, delivered)).toEqual({
      kind: "no-git",
      delivered: true,
    });
    const none = attemptFactsFrom({
      attempt: [scratch],
      convIds: [],
      pushIds: [],
      delivery: [],
    });
    expect(contextFrom(ATTEMPT, none)).toEqual({
      kind: "no-git",
      delivered: false,
    });
  });

  test("a repo attempt is measured from git, its land as corroboration", () => {
    const repo = {
      ...followedAttempt,
      workspace: { kind: "repo" as const, project: "game" },
    };
    const landed = attemptFactsFrom({
      attempt: [repo],
      convIds: [{ id: "conv-a" }],
      pushIds: [],
      delivery: [{ basis: "landed" }],
    });
    expect(contextFrom(ATTEMPT, landed)).toMatchObject({
      kind: "ok",
      ctx: {
        workspace: { kind: "repo", project: "game" },
        worktreePath: "/wt/a",
        ledgerPushes: 0,
        delivered: true,
      },
    });
  });

  test("a finished run with nothing to land is not landed work", () => {
    const scratch = {
      ...followedAttempt,
      workspace: { kind: "scratch" as const, profile: "p", input: null },
      worktreePath: null,
    };
    const finished = attemptFactsFrom({
      attempt: [scratch],
      convIds: [],
      pushIds: [],
      delivery: [{ basis: "nothing-to-land" }],
    });
    expect(contextFrom(ATTEMPT, finished)).toEqual({
      kind: "no-git",
      delivered: false,
    });
  });
});

describe("decideOverCommitted", () => {
  // The two exit policies' shapes (drop-and-exit's `exitSettlement`): Drop &
  // Close keeps only landed work; exit_clean delivers only on "none".
  const dropAndClose = (s: Standing) => (s === "landed" ? "keep" : "drop");
  const exitClean = (s: Standing) => (s === "none" ? "deliver" : "keep");

  function tree(dirty: boolean) {
    const reads = { count: 0 };
    return {
      reads,
      uncommitted: async () => {
        reads.count += 1;
        return dirty;
      },
    };
  }

  test("a decision that is the same on none and pending reads no tree", async () => {
    const t = tree(true);
    expect(await decideOverCommitted("none", dropAndClose, t.uncommitted)).toBe(
      "drop",
    );
    expect(t.reads.count).toBe(0);
  });

  test("a decision that differs reads the tree: uncommitted work is pending", async () => {
    const dirty = tree(true);
    expect(
      await decideOverCommitted("none", exitClean, dirty.uncommitted),
    ).toBe("keep");
    expect(dirty.reads.count).toBe(1);
    const clean = tree(false);
    expect(
      await decideOverCommitted("none", exitClean, clean.uncommitted),
    ).toBe("deliver");
  });

  test("a committed pending or landed standing reads no tree", async () => {
    const t = tree(false);
    expect(await decideOverCommitted("pending", exitClean, t.uncommitted)).toBe(
      "keep",
    );
    expect(
      await decideOverCommitted("landed", dropAndClose, t.uncommitted),
    ).toBe("keep");
    expect(t.reads.count).toBe(0);
  });
});
