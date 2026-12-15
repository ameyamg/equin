import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  classifyNetworkError,
  UNREACHABLE_CODES,
  UnreachableError,
  unreachableCodeOf,
} from "./unreachable";

/** The error a real fetch throws, or a failure when it answered. */
async function fetchError(url: string, init?: RequestInit): Promise<unknown> {
  try {
    const res = await fetch(url, init);
    await res.body?.cancel();
  } catch (err) {
    return err;
  }
  throw new Error(`${url} answered; expected a network failure`);
}

/** A loopback port nothing listens on: one just bound, then released. */
function closedPort(): number {
  const server = Bun.listen({
    hostname: "127.0.0.1",
    port: 0,
    socket: { data() {} },
  });
  const { port } = server;
  server.stop(true);
  return port;
}

describe("unreachableCodeOf, on what Bun really throws", () => {
  test("a name that does not resolve is ENOTFOUND", async () => {
    const err = await fetchError("http://equin-unreachable-test.invalid/");
    expect(unreachableCodeOf(err)).toBe("ENOTFOUND");
  });

  test("a port nothing listens on is ECONNREFUSED", async () => {
    const err = await fetchError(`http://127.0.0.1:${closedPort()}/`);
    expect(unreachableCodeOf(err)).toBe("ECONNREFUSED");
  });

  test("a unix socket path with no socket is ENOENT", async () => {
    const dir = mkdtempSync(join(tmpdir(), "unreachable-"));
    try {
      const err = await fetchError("http://localhost/", {
        unix: join(dir, "missing.sock"),
      } as RequestInit);
      expect(unreachableCodeOf(err)).toBe("ENOENT");
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  test("a host that answered and dropped the connection is not unreachable", async () => {
    const server = Bun.listen({
      hostname: "127.0.0.1",
      port: 0,
      socket: {
        open(s) {
          s.end();
        },
        data() {},
      },
    });
    try {
      const err = await fetchError(`http://127.0.0.1:${server.port}/`);
      expect((err as { code?: unknown }).code).toBe("ECONNRESET");
      expect(unreachableCodeOf(err)).toBeNull();
    } finally {
      server.stop(true);
    }
  });
});

describe("unreachableCodeOf", () => {
  test.each(UNREACHABLE_CODES.map((c) => [c]))("%s is unreachable", (code) => {
    const err = Object.assign(new TypeError("x"), { code });
    expect(unreachableCodeOf(err)).toBe(code);
  });

  test("anything else is not", () => {
    expect(
      unreachableCodeOf(new TypeError("undefined is not a function")),
    ).toBeNull();
    expect(
      unreachableCodeOf(Object.assign(new Error("x"), { code: "EPERM" })),
    ).toBeNull();
    expect(
      unreachableCodeOf(new DOMException("late", "TimeoutError")),
    ).toBeNull();
    expect(unreachableCodeOf({ code: "ENOTFOUND" })).toBeNull();
    expect(unreachableCodeOf("ENOTFOUND")).toBeNull();
  });
});

describe("classifyNetworkError", () => {
  test("a could-not-reach error becomes an UnreachableError carrying it", () => {
    const raw = Object.assign(new TypeError("getaddrinfo ENOTFOUND"), {
      code: "ENOTFOUND",
    });
    const out = classifyNetworkError(raw, "api.example.com", () => 1234);
    expect(out).toBeInstanceOf(UnreachableError);
    const u = out as UnreachableError;
    expect(u.host).toBe("api.example.com");
    expect(u.code).toBe("ENOTFOUND");
    expect(u.at).toBe(1234);
    expect(u.cause).toBe(raw);
    expect(u.message).toBe("Could not reach api.example.com (ENOTFOUND)");
    expect(unreachableCodeOf(u)).toBe("ENOTFOUND");
  });

  test("other errors come back untouched", () => {
    const bug = new TypeError("x is not a function");
    const reset = Object.assign(new TypeError("reset"), { code: "ECONNRESET" });
    const timeout = new DOMException("late", "TimeoutError");
    for (const err of [bug, reset, timeout, "a string"])
      expect(classifyNetworkError(err, "h")).toBe(err);
  });

  test("an error already classified is not wrapped again", () => {
    const u = new UnreachableError({
      host: "h",
      code: "ECONNREFUSED",
      at: 1,
      cause: null,
    });
    expect(classifyNetworkError(u, "other")).toBe(u);
  });
});
