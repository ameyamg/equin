import { describe, expect, test } from "bun:test";
import {
  AGENT_SOCKET_PARAM,
  agentBrowserMark,
  agentOriginHeaders,
  parseRequestClientKey,
  requestClientKey,
} from "./origin";

describe("request client key", () => {
  test("an agent client keys by its source, and reads back as no browser", () => {
    const req = new Request("http://x/", {
      headers: agentOriginHeaders("e2e:surface-shots"),
    });
    expect(requestClientKey(req)).toBe("agent:e2e:surface-shots");
    expect(parseRequestClientKey(requestClientKey(req))).toEqual({
      kind: "agent",
      source: "e2e:surface-shots",
      browser: false,
    });
  });

  test("a browser carrying the agent browser mark keys as a browser session", () => {
    const req = new Request("http://x/", {
      headers: agentBrowserMark("e2e:surface-shots").headers,
    });
    expect(requestClientKey(req)).toBe("agent-browser:e2e:surface-shots");
    expect(parseRequestClientKey(requestClientKey(req))).toEqual({
      kind: "agent",
      source: "e2e:surface-shots",
      browser: true,
    });
  });

  test("an unmarked request is `user`", () => {
    const key = requestClientKey(new Request("http://x/"));
    expect(key).toBe("user");
    expect(parseRequestClientKey(key)).toEqual({ kind: "user" });
  });

  test("a socket dialed with the page's agent mark keys by it", () => {
    const req = new Request(
      `http://x/ws/notifications?${AGENT_SOCKET_PARAM}=e2e%3Asurface-shots`,
    );
    expect(requestClientKey(req)).toBe("agent-browser:e2e:surface-shots");
  });

  test("any other key is refused", () => {
    expect(() => parseRequestClientKey("bogus")).toThrow(
      /not a request client key/,
    );
  });
});
