import { describe, expect, test } from "bun:test";
import { MAIN_WORKTREE_NAME } from "@plugins/infra/plugins/namespace/core";
import { SECRET_HISTORY_LIMIT } from "@plugins/infra/plugins/secrets/core";
import {
  applyWrite,
  emptyBlob,
  InstanceWriteRefusedError,
  listKeys,
  WorktreeRefusedError,
  metadataOf,
  readSealedValue,
  readValue,
  SealedReadRefusedError,
  upgradeBlob,
  type Access,
} from "./layers";
import {
  resolveScope,
  resolveWorktreeAccess,
  ScopeMismatchError,
  WorktreeAccessMismatchError,
} from "./legacy-scope";

const READABLE = { kind: "readable", why: "a test value" } as const;
const MAIN_ONLY = { kind: "main-only", why: "the server's SSH key" } as const;

/** An HTTP caller's access, as the handler builds it: main is main's exact name. */
function as(
  scope: Access["scope"],
  caller: string | null,
  worktrees: Access["worktrees"] = READABLE,
): Access {
  return { scope, caller, main: caller === MAIN_WORKTREE_NAME, worktrees };
}

const main = as("instance", MAIN_WORKTREE_NAME);
const wt = as("instance", "att-1-abc");
const film = as("instance", `promo-film.att-1-abc`);
const anon = as("instance", null);
const NS = "deploy-secrets";

describe("instance namespaces", () => {
  test("main writes the base; every caller reads it through", () => {
    const blob = emptyBlob();
    applyWrite(blob, main, NS, "K", "real", 1);
    expect(blob.namespaces[NS]?.K?.value).toBe("real");
    expect(readValue(blob, main, NS, "K")).toBe("real");
    expect(readValue(blob, wt, NS, "K")).toBe("real");
    expect(readValue(blob, anon, NS, "K")).toBe("real");
  });

  test("a worktree's write lands in its overlay; main still reads the base", () => {
    const blob = emptyBlob();
    applyWrite(blob, main, NS, "K", "real", 1);
    applyWrite(blob, film, NS, "K", "fake", 2);
    expect(readValue(blob, film, NS, "K")).toBe("fake");
    expect(readValue(blob, main, NS, "K")).toBe("real");
    expect(readValue(blob, wt, NS, "K")).toBe("real");
    expect(metadataOf(blob, main, NS, "K").updatedAt).toBe(1);
  });

  test("a composition namespace on main's checkout is not main", () => {
    const blob = emptyBlob();
    applyWrite(blob, as("instance", "promo-film"), NS, "K", "x", 1);
    expect(blob.namespaces[NS]).toBeUndefined();
    expect(readValue(blob, main, NS, "K")).toBeUndefined();
  });

  test("a worktree's delete tombstones its overlay; main's value stays and does not reappear", () => {
    const blob = emptyBlob();
    applyWrite(blob, main, NS, "K", "real", 1);
    expect(applyWrite(blob, wt, NS, "K", null, 2)).toBe(true);
    expect(readValue(blob, wt, NS, "K")).toBeUndefined();
    expect(metadataOf(blob, wt, NS, "K").set).toBe(false);
    expect(listKeys(blob, wt, NS)).toEqual([]);
    expect(readValue(blob, main, NS, "K")).toBe("real");
    expect(listKeys(blob, main, NS)).toEqual(["K"]);
  });

  test("deleting what the caller does not see is no write", () => {
    const blob = emptyBlob();
    expect(applyWrite(blob, wt, NS, "K", null, 1)).toBe(false);
    expect(blob.overlays).toEqual({});
  });

  test("an unidentified caller may not write an instance namespace", () => {
    const blob = emptyBlob();
    expect(() => applyWrite(blob, anon, NS, "K", "x", 1)).toThrow(
      InstanceWriteRefusedError,
    );
    expect(() => applyWrite(blob, anon, NS, "K", null, 1)).toThrow(
      InstanceWriteRefusedError,
    );
    expect(blob).toEqual(emptyBlob());
  });

  test("a listing merges the base and the caller's overlay", () => {
    const blob = emptyBlob();
    applyWrite(blob, main, NS, "A", "a", 1);
    applyWrite(blob, main, NS, "B", "b", 1);
    applyWrite(blob, wt, NS, "C", "c", 2);
    applyWrite(blob, wt, NS, "A", null, 2);
    expect(listKeys(blob, wt, NS).sort()).toEqual(["B", "C"]);
    expect(listKeys(blob, main, NS).sort()).toEqual(["A", "B"]);
    expect(listKeys(blob, anon, NS).sort()).toEqual(["A", "B"]);
  });
});

describe("machine namespaces", () => {
  test("one value: main writes it, every caller reads it when readable", () => {
    const blob = emptyBlob();
    const ns = "deploy-inspect";
    applyWrite(blob, as("machine", MAIN_WORKTREE_NAME), ns, "K", "v1", 1);
    // Central's own in-process callers are main, though they name no namespace.
    applyWrite(
      blob,
      { scope: "machine", caller: null, main: true, worktrees: READABLE },
      ns,
      "K",
      "v2",
      2,
    );
    for (const caller of [MAIN_WORKTREE_NAME, "att-2-def", null]) {
      expect(readValue(blob, as("machine", caller), ns, "K")).toBe("v2");
    }
    expect(blob.overlays).toEqual({});
  });

  test("a readable one is shared both ways: a non-main caller writes it too", () => {
    const blob = emptyBlob();
    applyWrite(
      blob,
      as("machine", "att-1-abc"),
      "claude-accounts",
      "K",
      "x",
      1,
    );
    expect(
      readValue(
        blob,
        as("machine", MAIN_WORKTREE_NAME),
        "claude-accounts",
        "K",
      ),
    ).toBe("x");
  });
});

describe("worktree access: main-only", () => {
  const mainOnly = (scope: Access["scope"], caller: string | null) =>
    as(scope, caller, MAIN_ONLY);

  test("main's value is refused to every non-main caller, naming why", () => {
    const blob = emptyBlob();
    applyWrite(
      blob,
      mainOnly("instance", MAIN_WORKTREE_NAME),
      NS,
      "K",
      "real",
      1,
    );
    expect(
      readValue(blob, mainOnly("instance", MAIN_WORKTREE_NAME), NS, "K"),
    ).toBe("real");
    for (const caller of ["att-1-abc", "promo-film", null]) {
      expect(() =>
        readValue(blob, mainOnly("instance", caller), NS, "K"),
      ).toThrow(/the server's SSH key — only main is handed it/);
    }
  });

  test("a caller that sent no declaration (an older build) is told unset — nothing of main's, and no refusal it cannot read", () => {
    const blob = emptyBlob();
    applyWrite(blob, main, NS, "K", "real", 1);
    expect(
      readValue(
        blob,
        as("instance", "att-1-abc", { kind: "undeclared" }),
        NS,
        "K",
      ),
    ).toBeUndefined();
    expect(() =>
      applyWrite(
        blob,
        as("machine", "att-1-abc", { kind: "undeclared" }),
        "config-fields",
        "K",
        "x",
        2,
      ),
    ).toThrow(/predates worktree-access declarations/);
  });

  test("deleting main's value from an overlay tombstones it there", () => {
    const blob = emptyBlob();
    applyWrite(
      blob,
      mainOnly("instance", MAIN_WORKTREE_NAME),
      NS,
      "K",
      "real",
      1,
    );
    const w = mainOnly("instance", "att-1-abc");
    expect(applyWrite(blob, w, NS, "K", null, 2)).toBe(true);
    expect(metadataOf(blob, w, NS, "K").set).toBe(false);
    expect(listKeys(blob, w, NS)).toEqual([]);
    expect(blob.namespaces[NS]?.K?.value).toBe("real");
  });

  test("its own overlay it reads back; main's stays untouched and unseen", () => {
    const blob = emptyBlob();
    applyWrite(
      blob,
      mainOnly("instance", MAIN_WORKTREE_NAME),
      NS,
      "K",
      "real",
      1,
    );
    const w = mainOnly("instance", "att-1-abc");
    applyWrite(blob, w, NS, "K", "mine", 2);
    expect(readValue(blob, w, NS, "K")).toBe("mine");
    applyWrite(blob, w, NS, "K", null, 3);
    expect(readValue(blob, w, NS, "K")).toBeUndefined();
    expect(blob.namespaces[NS]?.K?.value).toBe("real");
  });

  test("its first write records `changed` against its own layer, not main's value", () => {
    const blob = emptyBlob();
    applyWrite(
      blob,
      mainOnly("instance", MAIN_WORKTREE_NAME),
      NS,
      "K",
      "real",
      1,
    );
    const w = mainOnly("instance", "att-1-abc");
    applyWrite(blob, w, NS, "K", "real", 2);
    expect(metadataOf(blob, w, NS, "K").history).toEqual([
      { at: 2, op: "set", by: "att-1-abc", changed: true },
    ]);
  });

  test("a key nobody set reads as unset; has / meta / list still answer", () => {
    const blob = emptyBlob();
    applyWrite(
      blob,
      mainOnly("instance", MAIN_WORKTREE_NAME),
      NS,
      "K",
      "real",
      1,
    );
    const w = mainOnly("instance", "att-1-abc");
    expect(readValue(blob, w, NS, "other")).toBeUndefined();
    expect(metadataOf(blob, w, NS, "K").set).toBe(true);
    expect(listKeys(blob, w, NS)).toEqual(["K"]);
  });

  test("a machine namespace: refused both ways to a non-main caller", () => {
    const blob = emptyBlob();
    const ns = "config-fields";
    applyWrite(blob, mainOnly("machine", MAIN_WORKTREE_NAME), ns, "K", "v", 1);
    const w = mainOnly("machine", "att-1-abc");
    expect(() => readValue(blob, w, ns, "K")).toThrow(WorktreeRefusedError);
    expect(() => applyWrite(blob, w, ns, "K", "x", 2)).toThrow(
      WorktreeRefusedError,
    );
    expect(
      readValue(blob, mainOnly("machine", MAIN_WORKTREE_NAME), ns, "K"),
    ).toBe("v");
  });
});

describe("history", () => {
  test("records who, when and whether the value changed — never the value", () => {
    const blob = emptyBlob();
    applyWrite(blob, main, NS, "K", "a", 1);
    applyWrite(blob, main, NS, "K", "a", 2);
    applyWrite(blob, main, NS, "K", "b", 3);
    applyWrite(blob, main, NS, "K", null, 4);
    const { history, set } = metadataOf(blob, main, NS, "K");
    expect(set).toBe(false);
    expect(history).toEqual([
      { at: 1, op: "set", by: MAIN_WORKTREE_NAME, changed: true },
      { at: 2, op: "set", by: MAIN_WORKTREE_NAME, changed: false },
      { at: 3, op: "set", by: MAIN_WORKTREE_NAME, changed: true },
      { at: 4, op: "delete", by: MAIN_WORKTREE_NAME, changed: true },
    ]);
    expect(JSON.stringify(history)).not.toContain('"a"');
  });

  test("an overlay's first write compares with the base value it shadows", () => {
    const blob = emptyBlob();
    applyWrite(blob, main, NS, "K", "same", 1);
    applyWrite(blob, wt, NS, "K", "same", 2);
    expect(metadataOf(blob, wt, NS, "K").history).toEqual([
      { at: 2, op: "set", by: "att-1-abc", changed: false },
    ]);
    expect(metadataOf(blob, main, NS, "K").history).toHaveLength(1);
  });

  test(`keeps the last ${SECRET_HISTORY_LIMIT} writes`, () => {
    const blob = emptyBlob();
    for (let i = 0; i < SECRET_HISTORY_LIMIT + 5; i++) {
      applyWrite(blob, main, NS, "K", `v${i}`, i);
    }
    const { history } = metadataOf(blob, main, NS, "K");
    expect(history).toHaveLength(SECRET_HISTORY_LIMIT);
    expect(history[0]?.at).toBe(5);
    expect(history.at(-1)?.at).toBe(SECRET_HISTORY_LIMIT + 4);
  });
});

describe("upgradeBlob", () => {
  test("a v1 blob becomes the base with empty histories and no overlays", () => {
    const v1 = {
      version: 1,
      namespaces: { "deploy-secrets": { K: { value: "real", updatedAt: 7 } } },
    };
    const blob = upgradeBlob(v1);
    expect(blob).toEqual({
      version: 2,
      namespaces: {
        "deploy-secrets": { K: { value: "real", updatedAt: 7, history: [] } },
      },
      overlays: {},
    });
    expect(metadataOf(blob, wt, NS, "K")).toEqual({
      set: true,
      updatedAt: 7,
      history: [],
    });
  });

  test("a v2 blob reads back as itself", () => {
    const blob = emptyBlob();
    applyWrite(blob, wt, NS, "K", "x", 1);
    expect(upgradeBlob(JSON.parse(JSON.stringify(blob)))).toEqual(blob);
  });

  test("any other shape throws", () => {
    expect(() => upgradeBlob({ version: 3, namespaces: {} })).toThrow(
      /unexpected shape/,
    );
    expect(() => upgradeBlob(null)).toThrow(/unexpected shape/);
  });
});

describe("resolveScope", () => {
  test("a sent scope wins; a pre-scope caller's is read from the closed record", () => {
    expect(resolveScope("config-fields", "instance")).toBe("instance");
    expect(resolveScope("deploy-ssh", undefined)).toBe("instance");
    expect(resolveScope("auth-tokens", undefined)).toBe("machine");
  });

  test("a known instance namespace cannot be claimed as machine", () => {
    expect(() => resolveScope("deploy-secrets", "machine")).toThrow(
      ScopeMismatchError,
    );
    expect(resolveScope("deploy-secrets", "instance")).toBe("instance");
  });
});

describe("resolveWorktreeAccess", () => {
  test("a sent access wins; an older build's is readable only for the closed record", () => {
    expect(resolveWorktreeAccess("deploy-inspect", MAIN_ONLY)).toEqual(
      MAIN_ONLY,
    );
    expect(resolveWorktreeAccess("claude-accounts", undefined).kind).toBe(
      "readable",
    );
    expect(resolveWorktreeAccess("deploy-inspect", undefined).kind).toBe(
      "readable",
    );
    for (const ns of [
      "deploy-ssh",
      "deploy-secrets",
      "config-fields",
      "auth-tokens",
      "site-feeds",
    ]) {
      expect(resolveWorktreeAccess(ns, undefined)).toEqual({
        kind: "undeclared",
      });
    }
  });
});

describe("a readable claim for a known main-only namespace", () => {
  test("is refused: the declaration is main's, never a checkout's", () => {
    for (const ns of [
      "deploy-ssh",
      "deploy-secrets",
      "config-fields",
      "auth-tokens",
      "site-feeds",
      "deploy-secret-grants",
    ]) {
      expect(() => resolveWorktreeAccess(ns, READABLE)).toThrow(
        WorktreeAccessMismatchError,
      );
      expect(resolveWorktreeAccess(ns, MAIN_ONLY)).toEqual(MAIN_ONLY);
    }
    expect(resolveWorktreeAccess("brand-new-ns", READABLE)).toEqual(READABLE);
  });
});

describe("a sealed namespace (deploy-ssh)", () => {
  const SEALED = "deploy-ssh";
  const sealedAs = (
    caller: string | null,
    worktrees: Access["worktrees"] = MAIN_ONLY,
  ) => as("instance", caller, worktrees);

  test("its value is never read — main, a worktree, an anonymous caller, whatever they declare", () => {
    const blob = emptyBlob();
    applyWrite(blob, sealedAs(MAIN_WORKTREE_NAME), SEALED, "srv", "KEY", 1);
    applyWrite(blob, sealedAs("att-1-abc"), SEALED, "own", "WT-KEY", 2);
    for (const access of [
      sealedAs(MAIN_WORKTREE_NAME),
      sealedAs("att-1-abc"),
      sealedAs(null),
      // A checkout re-declaring it readable, or a build that sends nothing.
      sealedAs("att-1-abc", READABLE),
      sealedAs(MAIN_WORKTREE_NAME, { kind: "undeclared" }),
    ]) {
      expect(() => readValue(blob, access, SEALED, "srv")).toThrow(
        SealedReadRefusedError,
      );
      expect(() => readValue(blob, access, SEALED, "own")).toThrow(
        SealedReadRefusedError,
      );
    }
  });

  test("writes, has, meta and list keep working", () => {
    const blob = emptyBlob();
    applyWrite(blob, sealedAs(MAIN_WORKTREE_NAME), SEALED, "srv", "KEY", 1);
    expect(metadataOf(blob, sealedAs("att-1-abc"), SEALED, "srv").set).toBe(
      true,
    );
    expect(listKeys(blob, sealedAs(MAIN_WORKTREE_NAME), SEALED)).toEqual([
      "srv",
    ]);
    expect(
      applyWrite(blob, sealedAs(MAIN_WORKTREE_NAME), SEALED, "srv", null, 2),
    ).toBe(true);
    expect(
      metadataOf(blob, sealedAs(MAIN_WORKTREE_NAME), SEALED, "srv").set,
    ).toBe(false);
  });

  test("an agent run's read: main gets main's, a worktree only its own overlay's", () => {
    const blob = emptyBlob();
    applyWrite(blob, sealedAs(MAIN_WORKTREE_NAME), SEALED, "srv", "KEY", 1);
    applyWrite(blob, sealedAs("att-1-abc"), SEALED, "own", "WT-KEY", 2);
    expect(
      readSealedValue(blob, sealedAs(MAIN_WORKTREE_NAME), SEALED, "srv"),
    ).toBe("KEY");
    expect(readSealedValue(blob, sealedAs("att-1-abc"), SEALED, "own")).toBe(
      "WT-KEY",
    );
    expect(
      readSealedValue(blob, sealedAs(MAIN_WORKTREE_NAME), SEALED, "nope"),
    ).toBeUndefined();
    // Main's key, to anyone else — even one claiming the namespace readable.
    for (const access of [
      sealedAs("att-1-abc"),
      sealedAs("att-1-abc", READABLE),
      sealedAs("promo-film"),
      sealedAs(null),
      sealedAs(null, { kind: "undeclared" }),
    ]) {
      expect(() => readSealedValue(blob, access, SEALED, "srv")).toThrow(
        WorktreeRefusedError,
      );
    }
  });

  test("an agent run's read of an unsealed namespace is a bug, thrown", () => {
    expect(() => readSealedValue(emptyBlob(), main, NS, "K")).toThrow(
      /not sealed/,
    );
  });
});
