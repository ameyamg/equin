import { describe, expect, test } from "bun:test";
import { unreachableCodeOfText } from "./text";

describe("unreachableCodeOfText", () => {
  test.each([
    [
      "ssh: Could not resolve hostname box.example.com: nodename nor servname provided, or not known",
      "ENOTFOUND",
    ],
    [
      "ssh: Could not resolve hostname x: Name or service not known",
      "ENOTFOUND",
    ],
    [
      "fatal: unable to access 'https://github.com/a/b/': Could not resolve host: github.com",
      "ENOTFOUND",
    ],
    ["dial tcp: lookup api.github.com: no such host", "ENOTFOUND"],
    [
      "ssh: Could not resolve hostname x: Temporary failure in name resolution",
      "EAI_AGAIN",
    ],
    [
      "dial tcp: lookup github.com on 1.1.1.1:53: server misbehaving",
      "EAI_AGAIN",
    ],
    [
      "ssh: connect to host 1.2.3.4 port 22: Connection refused",
      "ECONNREFUSED",
    ],
    [
      "ssh: connect to host 1.2.3.4 port 22: Network is unreachable",
      "ENETUNREACH",
    ],
    ["dial tcp 140.82.112.3:443: connect: no route to host", "EHOSTUNREACH"],
    ["connect: Host is down", "EHOSTDOWN"],
  ] as const)("%s → %s", (text, code) => {
    expect(unreachableCodeOfText(text)).toBe(code);
  });

  test("a timeout, a reset or an answer names no code", () => {
    for (const text of [
      "ssh: connect to host 1.2.3.4 port 22: Operation timed out",
      "Connection reset by 1.2.3.4 port 22",
      "gh: Not Found (HTTP 404)",
      "",
    ])
      expect(unreachableCodeOfText(text)).toBeNull();
  });
});
