import { describe, expect, test } from "bun:test";
import type { ProcessReport } from "@plugins/reports/plugins/outbox/plugins/file/core";
import {
  GuardCrashedPayloadSchema,
  guardCrashedFingerprint,
} from "@plugins/reports/plugins/guard-crashed/core";
import {
  GuardCrashError,
  crashPayload,
  fileGuardCrash,
  repoFramesOf,
  type CrashReportSink,
} from "./crash-report";

const ROOT = "/repo/wt";

/** The incident's shape: EPERM thrown from real-path, under main-writes. */
function epermError(): Error {
  const err = new Error(
    "EPERM: operation not permitted, lstat '/Volumes/probe/a.txt'",
  ) as NodeJS.ErrnoException;
  err.code = "EPERM";
  err.stack =
    `Error: ${err.message}\n` +
    `    at lstatSync (native)\n` +
    `    at realTargetSync (${ROOT}/plugins/framework/plugins/tooling/plugins/guards/core/real-path.ts:41:7)\n` +
    `    at check (${ROOT}/plugins/framework/plugins/tooling/plugins/guards/core/guards/main-writes.ts:88:12)\n` +
    `    at ${ROOT}/node_modules/zod/index.js:1:1\n` +
    `    at other (/elsewhere/x.ts:3:3)`;
  return err;
}

const CALL = {
  guard: "main-writes",
  tool: "Bash",
  toolInput: { command: "cp a ~/Downloads/a.txt" },
  cwd: ROOT,
  transcript: "/t/session.jsonl",
};

function fakeSink(opts: {
  changed?: boolean;
  base?: boolean;
  outcome?: string;
}): CrashReportSink & { filed: ProcessReport[] } {
  const filed: ProcessReport[] = [];
  return {
    filed,
    async file(report) {
      filed.push(report);
      return { outcome: opts.outcome ?? "written" };
    },
    async mergeBase() {
      return opts.base === false
        ? { ok: false, reason: "no main" }
        : { ok: true, mergeBase: "a".repeat(40) };
    },
    async changedSince() {
      return opts.changed ?? false;
    },
  };
}

describe("repoFramesOf", () => {
  test("keeps this repo's frames, innermost first, without node_modules or outside paths", () => {
    expect(repoFramesOf(epermError().stack!, ROOT)).toEqual([
      {
        fn: "realTargetSync",
        path: "plugins/framework/plugins/tooling/plugins/guards/core/real-path.ts",
      },
      {
        fn: "check",
        path: "plugins/framework/plugins/tooling/plugins/guards/core/guards/main-writes.ts",
      },
    ]);
  });
});

describe("crashPayload", () => {
  test("passes the kind's schema, with repo paths made relative", () => {
    const { payload, paths } = crashPayload(CALL, epermError(), ROOT);
    expect(GuardCrashedPayloadSchema.parse(payload)).toEqual(payload);
    expect(payload.errorCode).toBe("EPERM");
    expect(payload.topFrame).toBe(
      "realTargetSync @ plugins/framework/plugins/tooling/plugins/guards/core/real-path.ts",
    );
    expect(payload.stack).not.toContain(`${ROOT}/`);
    expect(payload.checkout).toBe("wt");
    expect(paths).toHaveLength(2);
  });

  test("one bug is one row: the fingerprint ignores the call's own paths", () => {
    const a = crashPayload(CALL, epermError(), ROOT).payload;
    const other = epermError();
    other.message = "EPERM: operation not permitted, lstat '/Volumes/probe/b'";
    const b = crashPayload(CALL, other, ROOT).payload;
    expect(guardCrashedFingerprint(a)).toBe(guardCrashedFingerprint(b));
  });

  test("a thrown non-error is named so", () => {
    const { payload } = crashPayload(CALL, "boom", ROOT);
    expect(payload.errorName).toBe("non-error");
    expect(payload.topFrame).toBeNull();
  });
});

describe("fileGuardCrash", () => {
  test("files the crash with its code location", async () => {
    const sink = fakeSink({});
    expect(
      await fileGuardCrash(CALL, epermError(), ROOT, async () => sink),
    ).toEqual({
      kind: "filed",
    });
    expect(sink.filed).toHaveLength(1);
    expect(sink.filed[0]!.kind).toBe("guard-crashed");
    expect(sink.filed[0]!.code?.paths).toHaveLength(2);
  });

  test("a crash in code this checkout changed is its own, not filed", async () => {
    const sink = fakeSink({ changed: true });
    const filing = await fileGuardCrash(
      CALL,
      epermError(),
      ROOT,
      async () => sink,
    );
    expect(filing.kind).toBe("own-edit");
    expect(sink.filed).toHaveLength(0);
  });

  test("no branch point: filed without one", async () => {
    const sink = fakeSink({ base: false });
    expect(
      (await fileGuardCrash(CALL, epermError(), ROOT, async () => sink)).kind,
    ).toBe("filed");
    expect(sink.filed[0]!.code).toBeUndefined();
  });

  test("an outbox that refuses is said so, never thrown", async () => {
    const filing = await fileGuardCrash(CALL, epermError(), ROOT, async () =>
      fakeSink({ outcome: "refused" }),
    );
    expect(filing).toEqual({
      kind: "not-filed",
      why: "the report outbox answered refused",
    });
  });
});

describe("GuardCrashError", () => {
  test("says the guard is at fault, then carries the guard's stack", () => {
    const cause = epermError();
    const err = new GuardCrashError(CALL, { kind: "filed" }, cause);
    expect(err.message).toContain("a bug in the guard, not in your command");
    expect(err.message).toContain("you need not relay it");
    expect(err.stack).toContain("at realTargetSync");
    expect(err.cause).toBe(cause);
  });
});
