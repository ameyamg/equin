import { describe, expect, it } from "bun:test";
import { z } from "zod";
import type { SshTarget } from "@plugins/infra/plugins/ssh/server";
import type {
  LinkRequest,
  LinkRequestOutcome,
} from "@plugins/apps/plugins/deploy/plugins/box-link/plugins/link-key/server";
import {
  hostQueryRequest,
  hostWriteRequest,
  mapLinkOutcome,
  queryOverSsh,
  writeOverSsh,
  type DeploymentTarget,
  type QueryDeps,
  type ThisInstanceResponse,
} from "./query-over-ssh";

const TARGET: SshTarget = {
  host: "box.example",
  port: 22,
  user: "equin-link",
  privateKey: "KEY",
  hostKey: { mode: "pinned", knownHostsLine: "box ssh-ed25519 AAAA" },
};

const PATH = "/api/host-only/things?q=abc_DEF-123&limit=5";

const ThingsSchema = z.object({ things: z.array(z.string()) }).strict();

function answered(body: string | null, status = 200): LinkRequestOutcome {
  return { kind: "response", status, body };
}

const noInstance = async (): Promise<ThisInstanceResponse> => {
  throw new Error("this instance must not be asked");
};

const noLink: QueryDeps["requestOverLink"] = async () => {
  throw new Error("the link must not be dialed");
};

const READY: DeploymentTarget = {
  kind: "ready",
  target: TARGET,
  loopbackPort: 9123,
};

describe("hostQueryRequest", () => {
  it("GETs the path as written, with a 10 s answer deadline", () => {
    expect(hostQueryRequest(PATH)).toEqual({
      pathAndQuery: PATH,
      method: "GET",
      answerMs: 10_000,
    });
  });

  it("carries the answer cap", () => {
    expect(hostQueryRequest(PATH, { maxAnswerBytes: 1024 })).toMatchObject({
      maxAnswerBytes: 1024,
    });
  });

  it("refuses a non-positive or fractional cap", () => {
    expect(() => hostQueryRequest(PATH, { maxAnswerBytes: 0 })).toThrow();
    expect(() => hostQueryRequest(PATH, { maxAnswerBytes: 1.5 })).toThrow();
  });

  it("refuses a route outside the host-only prefix", () => {
    expect(() => hostQueryRequest("/api/things")).toThrow(
      /outside \/api\/host-only\//,
    );
  });

  it("refuses a path a URL would re-spell", () => {
    for (const path of [
      "/api/host-only/x?q=a b",
      "/api/host-only/x?q='a'",
      "/api/host-only/x?q=a\\b",
      "/api/host-only/x#frag",
    ]) {
      expect(() => hostQueryRequest(path)).toThrow(/re-spell/);
    }
  });
});

describe("hostWriteRequest", () => {
  it("POSTs the JSON body, with the write's deadline", () => {
    expect(hostWriteRequest(PATH, '{"a":1}', { maxSeconds: 120 })).toEqual({
      pathAndQuery: PATH,
      method: "POST",
      answerMs: 120_000,
      jsonBody: '{"a":1}',
    });
    expect(hostWriteRequest(PATH, undefined)).not.toHaveProperty("jsonBody");
  });

  it("refuses a deadline outside 1..600 and the paths a read refuses", () => {
    expect(() =>
      hostWriteRequest(PATH, undefined, { maxSeconds: 0 }),
    ).toThrow();
    expect(() =>
      hostWriteRequest(PATH, undefined, { maxSeconds: 601 }),
    ).toThrow();
    expect(() => hostWriteRequest("/api/things", undefined)).toThrow(
      /outside \/api\/host-only\//,
    );
  });
});

describe("mapLinkOutcome", () => {
  it("parses an answer with the caller's schema", () => {
    expect(
      mapLinkOutcome(
        answered(JSON.stringify({ things: ["a"] })),
        PATH,
        ThingsSchema,
      ),
    ).toEqual({ kind: "answer", value: { things: ["a"] } });
  });

  it("names non-JSON and schema-refused answers unreadable, never empty", () => {
    expect(
      mapLinkOutcome(answered("<html>502</html>"), PATH, ThingsSchema).kind,
    ).toBe("unreadable-answer");
    expect(
      mapLinkOutcome(answered('{"things":3}'), PATH, ThingsSchema).kind,
    ).toBe("unreadable-answer");
  });

  it("maps a 404 to route-missing and any other error to curl's 22", () => {
    expect(mapLinkOutcome(answered("no", 404), PATH, ThingsSchema)).toEqual({
      kind: "route-missing",
      path: PATH,
    });
    expect(mapLinkOutcome(answered("boom", 500), PATH, ThingsSchema)).toEqual({
      kind: "request-failed",
      exitCode: 22,
      stderr: "HTTP 500: boom",
    });
  });

  it("refuses an answer over the cap unread", () => {
    expect(
      mapLinkOutcome(answered(null), PATH, ThingsSchema, {
        maxAnswerBytes: 10,
      }).kind,
    ).toBe("unreadable-answer");
    const big = JSON.stringify({ things: ["€".repeat(400)] });
    expect(
      mapLinkOutcome(answered(big), PATH, ThingsSchema, {
        maxAnswerBytes: 1_000,
      }).kind,
    ).toBe("unreadable-answer");
  });

  it("maps no answer onto the curl code that names why", () => {
    const cases = [
      ["refused", 7],
      ["timeout", 28],
      ["closed", null],
    ] as const;
    for (const [reason, exitCode] of cases) {
      expect(
        mapLinkOutcome(
          { kind: "no-answer", reason, message: "why" },
          PATH,
          ThingsSchema,
        ),
      ).toEqual({ kind: "request-failed", exitCode, stderr: "why" });
    }
  });

  it("names a refused key or port as the link not installed: deploy once", () => {
    expect(
      mapLinkOutcome(
        {
          kind: "ssh-failed",
          failure: "auth",
          message: "m",
          stderr: "Permission denied (publickey).",
        },
        PATH,
        ThingsSchema,
      ),
    ).toEqual({
      kind: "link-not-installed",
      cause: "key-refused",
      stderr: "Permission denied (publickey).",
    });
    expect(
      mapLinkOutcome(
        {
          kind: "ssh-failed",
          failure: "forwarding-refused",
          message: "m",
          stderr: "administratively prohibited",
        },
        PATH,
        ThingsSchema,
      ),
    ).toEqual({
      kind: "link-not-installed",
      cause: "port-not-permitted",
      stderr: "administratively prohibited",
    });
  });

  it("maps every other SSH failure to ssh-failed with its kind", () => {
    for (const failure of [
      "dns",
      "unreachable",
      "timeout",
      "host-key-mismatch",
      "disconnected",
      "unknown",
    ] as const) {
      expect(
        mapLinkOutcome(
          { kind: "ssh-failed", failure, message: "m", stderr: "s" },
          PATH,
          ThingsSchema,
        ),
      ).toEqual({ kind: "ssh-failed", failure, message: "m", stderr: "s" });
    }
  });
});

describe("queryOverSsh", () => {
  it("sends the request over the link to the resolved target and port", async () => {
    const calls: { target: SshTarget; port: number; request: LinkRequest }[] =
      [];
    const result = await queryOverSsh(
      {
        resolveDeployment: async () => READY,
        requestOverLink: async (target, port, request) => {
          calls.push({ target, port, request });
          return answered(JSON.stringify({ things: [] }));
        },
        fetchThisInstance: noInstance,
      },
      "dep-1",
      PATH,
      ThingsSchema,
    );
    expect(result).toEqual({ kind: "answer", value: { things: [] } });
    expect(calls).toEqual([
      {
        target: TARGET,
        port: 9123,
        request: { pathAndQuery: PATH, method: "GET", answerMs: 10_000 },
      },
    ]);
  });

  it("never dials when the deployment does not resolve", async () => {
    const cases: Array<[DeploymentTarget, unknown]> = [
      [{ kind: "not-found" }, { kind: "not-found" }],
      [{ kind: "unverified" }, { kind: "unverified" }],
      [
        { kind: "no-link-key" },
        { kind: "link-not-installed", cause: "no-key", stderr: "" },
      ],
    ];
    for (const [resolved, expected] of cases) {
      const result = await queryOverSsh(
        {
          resolveDeployment: async () => resolved,
          requestOverLink: noLink,
          fetchThisInstance: noInstance,
        },
        "dep-1",
        PATH,
        ThingsSchema,
      );
      expect(result).toEqual(expected as typeof result);
    }
  });
});

describe("queryOverSsh on a this-instance box", () => {
  async function ask(
    response: ThisInstanceResponse,
    path = PATH,
  ): Promise<{ result: unknown; paths: string[] }> {
    const paths: string[] = [];
    const result = await queryOverSsh(
      {
        resolveDeployment: async () => ({ kind: "this-instance" }),
        requestOverLink: noLink,
        fetchThisInstance: async (p) => {
          paths.push(p);
          return response;
        },
      },
      "dep-1",
      path,
      ThingsSchema,
    );
    return { result, paths };
  }

  it("parses the gateway's answer without dialing", async () => {
    const { result, paths } = await ask({
      kind: "response",
      status: 200,
      body: JSON.stringify({ things: ["a"] }),
    });
    expect(result).toEqual({ kind: "answer", value: { things: ["a"] } });
    expect(paths).toEqual([PATH]);
  });

  it("maps a 404, another HTTP error and a connection failure", async () => {
    expect(
      (await ask({ kind: "response", status: 404, body: "nope" })).result,
    ).toEqual({ kind: "route-missing", path: PATH });
    expect(
      (await ask({ kind: "response", status: 502, body: "nope" })).result,
    ).toEqual({
      kind: "request-failed",
      exitCode: 22,
      stderr: "HTTP 502: nope",
    });
    expect(
      (await ask({ kind: "unreachable", message: "refused" })).result,
    ).toEqual({ kind: "request-failed", exitCode: 7, stderr: "refused" });
  });

  it("still refuses a path outside the host-only prefix", async () => {
    let thrown: unknown;
    try {
      await ask({ kind: "response", status: 200, body: "{}" }, "/api/things");
    } catch (err) {
      thrown = err;
    }
    expect(String(thrown)).toMatch(/outside \/api\/host-only\//);
  });
});

describe("writeOverSsh", () => {
  it("sends the JSON body as the request's body, with its deadline", async () => {
    const requests: LinkRequest[] = [];
    const result = await writeOverSsh(
      {
        resolveDeployment: async () => READY,
        requestOverLink: async (_target, _port, request) => {
          requests.push(request);
          return answered(JSON.stringify({ things: ["done"] }));
        },
        fetchThisInstance: noInstance,
      },
      "dep-1",
      "/api/host-only/things/put",
      { secret: "it's $(not) a shell word" },
      ThingsSchema,
      { maxSeconds: 60 },
    );
    expect(result).toEqual({ kind: "answer", value: { things: ["done"] } });
    expect(requests).toEqual([
      {
        pathAndQuery: "/api/host-only/things/put",
        method: "POST",
        answerMs: 60_000,
        jsonBody: JSON.stringify({ secret: "it's $(not) a shell word" }),
      },
    ]);
  });

  it("POSTs through this instance's gateway for a stand-in box", async () => {
    const requests: unknown[] = [];
    const result = await writeOverSsh(
      {
        resolveDeployment: async () => ({ kind: "this-instance" }),
        requestOverLink: noLink,
        fetchThisInstance: async (path, request) => {
          requests.push({ path, request });
          return { kind: "response", status: 200, body: '{"things":[]}' };
        },
      },
      "dep-1",
      PATH,
      { a: 1 },
      ThingsSchema,
    );
    expect(result).toEqual({ kind: "answer", value: { things: [] } });
    expect(requests).toEqual([
      {
        path: PATH,
        request: { method: "POST", maxSeconds: 10, body: '{"a":1}' },
      },
    ]);
  });

  it("answers an unresolved deployment without dialing", async () => {
    const result = await writeOverSsh(
      {
        resolveDeployment: async () => ({ kind: "unverified" }),
        requestOverLink: noLink,
        fetchThisInstance: noInstance,
      },
      "dep-1",
      PATH,
      undefined,
      ThingsSchema,
    );
    expect(result).toEqual({ kind: "unverified" });
  });
});
