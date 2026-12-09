import { describe, expect, test } from "bun:test";
import { REPO_REAP_GRACE_MS, repoCheckoutExpired } from "./reap-policy";

const now = Date.UTC(2026, 11, 9);
const past = new Date(now - REPO_REAP_GRACE_MS - 1);
const recent = new Date(now - 1000);

describe("repoCheckoutExpired", () => {
  test("a live attempt never expires", () => {
    expect(
      repoCheckoutExpired(
        {
          mtimeMs: 0,
          attempt: { retained: true, finishedAt: null, taskDroppedAt: null },
        },
        now,
      ),
    ).toEqual({ expired: false });
  });

  test("a finished attempt expires past the grace, not before", () => {
    const at = (finishedAt: Date) =>
      repoCheckoutExpired(
        {
          mtimeMs: 0,
          attempt: { retained: false, finishedAt, taskDroppedAt: null },
        },
        now,
      );
    expect(at(past)).toMatchObject({ expired: true });
    expect(at(recent)).toEqual({ expired: false });
  });

  test("a retained attempt waits for its task to be dropped", () => {
    expect(
      repoCheckoutExpired(
        {
          mtimeMs: 0,
          attempt: { retained: true, finishedAt: past, taskDroppedAt: null },
        },
        now,
      ),
    ).toEqual({ expired: false });
    expect(
      repoCheckoutExpired(
        {
          mtimeMs: 0,
          attempt: { retained: true, finishedAt: null, taskDroppedAt: past },
        },
        now,
      ),
    ).toEqual({ expired: true, reason: "task dropped past the grace" });
  });

  test("with no attempt row, only a checkout untouched past the grace expires", () => {
    expect(
      repoCheckoutExpired({ mtimeMs: past.getTime(), attempt: null }, now),
    ).toMatchObject({ expired: true });
    expect(
      repoCheckoutExpired({ mtimeMs: recent.getTime(), attempt: null }, now),
    ).toEqual({ expired: false });
  });
});
