import { describe, expect, test } from "bun:test";
import { defineSecretNamespace } from "./namespaces";

const MAIN_ONLY = { kind: "main-only", why: "a test key" } as const;
const READABLE = { kind: "readable", why: "a test key" } as const;

describe("defineSecretNamespace", () => {
  test("carries its scope and worktree access; idempotent for the same declaration", () => {
    const a = defineSecretNamespace("test-ns-same", {
      scope: "instance",
      worktrees: MAIN_ONLY,
    });
    const b = defineSecretNamespace("test-ns-same", {
      scope: "instance",
      worktrees: MAIN_ONLY,
    });
    expect(a).toEqual({
      id: "test-ns-same",
      scope: "instance",
      worktrees: MAIN_ONLY,
      sealed: null,
    } as typeof a);
    expect(b.scope).toBe("instance");
  });

  test("one id with two scopes throws", () => {
    defineSecretNamespace("test-ns-two", {
      scope: "machine",
      worktrees: MAIN_ONLY,
    });
    expect(() =>
      defineSecretNamespace("test-ns-two", {
        scope: "instance",
        worktrees: MAIN_ONLY,
      }),
    ).toThrow(/declared both/);
  });

  test("one id with two worktree accesses throws", () => {
    defineSecretNamespace("test-ns-access", {
      scope: "machine",
      worktrees: MAIN_ONLY,
    });
    expect(() =>
      defineSecretNamespace("test-ns-access", {
        scope: "machine",
        worktrees: READABLE,
      }),
    ).toThrow(/worktree access/);
  });

  test("a worktree access must say why", () => {
    expect(() =>
      defineSecretNamespace("test-ns-why", {
        scope: "machine",
        worktrees: { kind: "readable", why: " " },
      }),
    ).toThrow(/must say why/);
  });

  test("an id that is not lowercase-hyphen throws", () => {
    expect(() =>
      defineSecretNamespace("Bad_NS", {
        scope: "machine",
        worktrees: MAIN_ONLY,
      }),
    ).toThrow(/lowercase-hyphen/);
  });
});

describe("sealed namespaces", () => {
  test("a sealed declaration must be in central's record, and a listed one must be sealed", () => {
    expect(() =>
      defineSecretNamespace("test-ns-sealed-unlisted", {
        scope: "instance",
        worktrees: MAIN_ONLY,
        sealed: "ssh-key",
      }),
    ).toThrow(/does not list it/);
    expect(() =>
      defineSecretNamespace("deploy-ssh", {
        scope: "instance",
        worktrees: MAIN_ONLY,
      }),
    ).toThrow(/declare it sealed/);
  });

  test("a sealed namespace is main-only", () => {
    expect(() =>
      defineSecretNamespace("deploy-ssh", {
        scope: "instance",
        worktrees: READABLE,
        sealed: "ssh-key",
      }),
    ).toThrow(/must be "main-only"/);
    const ns = defineSecretNamespace("deploy-ssh", {
      scope: "instance",
      worktrees: MAIN_ONLY,
      sealed: "ssh-key",
    });
    expect(ns.sealed).toBe("ssh-key");
  });
});
