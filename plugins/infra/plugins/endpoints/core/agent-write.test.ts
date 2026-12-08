import { afterEach, describe, expect, test } from "bun:test";
import { z } from "zod";
import {
  asNamespace,
  MAIN_WORKTREE_NAME,
  type Namespace,
} from "@plugins/infra/plugins/namespace/core";
import { agentOriginHeaders } from "@plugins/infra/plugins/request-origin/core";
import {
  declareRuntimeNamespace,
  hasRuntimeNamespace,
  runtimeNamespace,
} from "@plugins/infra/plugins/runtime-identity/core";
import { resetRuntimeNamespaceForTest } from "@plugins/infra/plugins/runtime-identity/core/testing";
import { defineEndpoint } from "./define-endpoint";
import { implement, rawEndpointHandler } from "./implement";
import {
  agentWriteRefusedMessage,
  isAgentWriteRefusal,
  MAIN_WRITE_GRANT_HEADER,
  mainWriteAuthority,
  type MainWriteAnswer,
  type MainWriteAsk,
} from "./agent-write";

// The gate is decided at registration from `isMain()`, so each case declares
// the namespace BEFORE building its handler, and the suite puts the preload's
// declaration back afterwards.
const preloaded: Namespace | undefined = hasRuntimeNamespace()
  ? runtimeNamespace()
  : undefined;

function runAs(ns: Namespace): void {
  resetRuntimeNamespaceForTest();
  declareRuntimeNamespace(ns);
}

afterEach(() => {
  resetRuntimeNamespaceForTest();
  if (preloaded !== undefined) declareRuntimeNamespace(preloaded);
});

const write = defineEndpoint({
  route: "POST /api/thing",
  body: z.object({ a: z.string() }),
  response: z.object({ ran: z.boolean() }),
});
const telemetry = defineEndpoint({
  route: "POST /api/beacon",
  response: z.object({ ran: z.boolean() }),
  agentWrite: "telemetry",
});
const read = defineEndpoint({
  route: "GET /api/thing",
  response: z.object({ ran: z.boolean() }),
});

function request(
  method: string,
  headers: Record<string, string> = {},
): Request {
  return new Request("http://localhost/api/thing", {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: method === "GET" ? undefined : JSON.stringify({ a: "x" }),
  });
}

const agent = agentOriginHeaders("e2e:agent-write-test");
const browser = {
  "sec-fetch-site": "same-origin",
  origin: "http://equin.localhost",
};

describe("main's agent-write gate", () => {
  test("refuses an agent's write on main, before the handler runs", async () => {
    runAs(MAIN_WORKTREE_NAME);
    let ran = false;
    const handler = implement(write, () => {
      ran = true;
      return { ran };
    });
    const res = await handler(request("POST", agent), {});
    expect(res.status).toBe(403);
    const body: unknown = await res.json();
    expect(isAgentWriteRefusal(res.status, body)).toBe(true);
    expect(body).toMatchObject({
      message: agentWriteRefusedMessage(write.route),
    });
    expect(agentWriteRefusedMessage(write.route)).toContain("./equin build");
    expect(ran).toBe(false);
  });

  test("passes the same write from the user's browser", async () => {
    runAs(MAIN_WORKTREE_NAME);
    const handler = implement(write, () => ({ ran: true }));
    const res = await handler(request("POST", browser), {});
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ran: true });
  });

  test("passes an agent's write on a namespace other than main", async () => {
    runAs(asNamespace("att-1-test"));
    const handler = implement(write, () => ({ ran: true }));
    const res = await handler(request("POST", agent), {});
    expect(res.status).toBe(200);
  });

  test("passes an agent's write to an endpoint declaring agentWrite", async () => {
    runAs(MAIN_WORKTREE_NAME);
    const handler = implement(telemetry, () => ({ ran: true }));
    const res = await handler(request("POST", agent), {});
    expect(res.status).toBe(200);
  });

  test("never touches a GET", async () => {
    runAs(MAIN_WORKTREE_NAME);
    const handler = implement(read, () => ({ ran: true }));
    const res = await handler(request("GET", agent), {});
    expect(res.status).toBe(200);
  });

  test("a raw write handler is gated the same way", async () => {
    runAs(MAIN_WORKTREE_NAME);
    let ran = false;
    const handler = rawEndpointHandler(write, () => {
      ran = true;
      return new Response("ok");
    });
    expect((await handler(request("POST", agent), {})).status).toBe(403);
    expect(ran).toBe(false);
    expect((await handler(request("POST", browser), {})).status).toBe(200);
  });

  test("agentWrite on a GET is a boot-time error", () => {
    defineEndpoint({
      route: "GET /api/bogus",
      // @ts-expect-error — a read cannot declare agentWrite (tsc)
      agentWrite: "telemetry",
    });
    // …and a contract assembled around the type still fails at registration.
    const bogus = {
      ...defineEndpoint({ route: "GET /api/bogus" }),
      agentWrite: "telemetry" as const,
    };
    expect(() => implement(bogus, () => undefined)).toThrow(/agentWrite/);
  });
});

describe("main write gate: the authority decides a tool's write", () => {
  const asked: MainWriteAsk[] = [];
  function deciding(answer: MainWriteAnswer): void {
    asked.length = 0;
    mainWriteAuthority.register((a) => {
      asked.push(a);
      return Promise.resolve(answer);
    });
  }
  afterEach(() => mainWriteAuthority.register(null));

  const visitorWrite = defineEndpoint({
    route: "POST /api/visitor-thing",
    response: z.object({ ran: z.boolean() }),
    access: { visitor: "a deployed site's page reports through it" },
  });

  test("a tool's write on main is asked about, and runs when allowed", async () => {
    runAs(MAIN_WORKTREE_NAME);
    deciding({ kind: "allow" });
    let ran = false;
    const handler = implement(write, () => {
      ran = true;
      return { ran };
    });
    const res = await handler(
      request("POST", { "user-agent": "curl/8.7.1" }),
      {},
    );
    expect(res.status).toBe(200);
    expect(ran).toBe(true);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({
      method: "POST",
      route: write.route,
      path: "/api/thing",
      caller: "tool",
      userAgent: "curl/8.7.1",
      grantToken: null,
    });
  });

  test("a refusal stops it before the handler, as a main-write refusal", async () => {
    runAs(MAIN_WORKTREE_NAME);
    deciding({ kind: "refuse", message: "no" });
    let ran = false;
    const handler = implement(write, () => {
      ran = true;
      return { ran };
    });
    const res = await handler(request("POST"), {});
    expect(res.status).toBe(403);
    const body: unknown = await res.json();
    expect(body).toEqual({
      reason: "main-write-refused",
      route: write.route,
      message: "no",
    });
    expect(isAgentWriteRefusal(res.status, body)).toBe(true);
    expect(ran).toBe(false);
  });

  test("fails closed with no authority attached", async () => {
    runAs(MAIN_WORKTREE_NAME);
    mainWriteAuthority.register(null);
    const handler = implement(write, () => ({ ran: true }));
    const res = await handler(request("POST"), {});
    expect(res.status).toBe(403);
  });

  test("a browser's write is not asked about", async () => {
    runAs(MAIN_WORKTREE_NAME);
    deciding({ kind: "refuse", message: "no" });
    const handler = implement(write, () => ({ ran: true }));
    const res = await handler(
      request("POST", {
        "sec-fetch-site": "same-origin",
        origin: "http://equin.localhost",
      }),
      {},
    );
    expect(res.status).toBe(200);
    expect(asked).toHaveLength(0);
  });

  test("an Origin without fetch metadata is asked about as unknown", async () => {
    runAs(MAIN_WORKTREE_NAME);
    deciding({ kind: "allow" });
    const handler = implement(write, () => ({ ran: true }));
    await handler(request("POST", { origin: "http://equin.localhost" }), {});
    expect(asked.map((e) => e.caller)).toEqual(["unknown"]);
  });

  test("the window token is handed to the authority", async () => {
    runAs(MAIN_WORKTREE_NAME);
    deciding({ kind: "allow" });
    const handler = implement(write, () => ({ ran: true }));
    await handler(request("POST", { [MAIN_WRITE_GRANT_HEADER]: "tok" }), {});
    expect(asked.map((e) => e.grantToken)).toEqual(["tok"]);
  });

  test("a declared agent channel is not asked about", async () => {
    runAs(MAIN_WORKTREE_NAME);
    deciding({ kind: "refuse", message: "no" });
    const handler = implement(telemetry, () => ({ ran: true }));
    expect((await handler(request("POST"), {})).status).toBe(200);
    expect(asked).toHaveLength(0);
  });

  test("a route open to visitors is not the owner's, so not asked about", async () => {
    runAs(MAIN_WORKTREE_NAME);
    deciding({ kind: "refuse", message: "no" });
    const handler = implement(visitorWrite, () => ({ ran: true }));
    expect((await handler(request("POST"), {})).status).toBe(200);
    expect(asked).toHaveLength(0);
  });

  test("nothing is asked off main", async () => {
    runAs(asNamespace("att-1-test"));
    deciding({ kind: "refuse", message: "no" });
    const handler = implement(write, () => ({ ran: true }));
    expect((await handler(request("POST"), {})).status).toBe(200);
    expect(asked).toHaveLength(0);
  });

  test("the agent browser without a token is refused, never asked", async () => {
    runAs(MAIN_WORKTREE_NAME);
    deciding({ kind: "allow" });
    const handler = implement(write, () => ({ ran: true }));
    const res = await handler(request("POST", agent), {});
    expect(res.status).toBe(403);
    expect(asked).toHaveLength(0);
  });

  test("the agent browser with a token is asked about as agent-browser", async () => {
    runAs(MAIN_WORKTREE_NAME);
    deciding({ kind: "allow" });
    const handler = implement(write, () => ({ ran: true }));
    const res = await handler(
      request("POST", { ...agent, [MAIN_WRITE_GRANT_HEADER]: "tok" }),
      {},
    );
    expect(res.status).toBe(200);
    expect(asked.map((e) => e.caller)).toEqual(["agent-browser"]);
  });

  test("a raw write handler asks the same way", async () => {
    runAs(MAIN_WORKTREE_NAME);
    deciding({ kind: "refuse", message: "no" });
    let ran = false;
    const handler = rawEndpointHandler(write, () => {
      ran = true;
      return new Response("ok");
    });
    expect((await handler(request("POST"), {})).status).toBe(403);
    expect(ran).toBe(false);
  });
});
