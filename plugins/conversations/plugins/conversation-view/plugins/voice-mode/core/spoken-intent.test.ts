import { describe, expect, test } from "bun:test";
import { spokenIntent } from "./spoken-intent";

describe("spokenIntent — what a finished spoken turn does", () => {
  test("'stop' stops a running turn, and only silences an idle one", () => {
    expect(spokenIntent("Stop.", "writing")).toEqual({ kind: "stop" });
    expect(spokenIntent("stop", "tool")).toEqual({ kind: "stop" });
    expect(spokenIntent("stop", "idle")).toEqual({ kind: "silence" });
  });
  test("a turn over a reply being written runs now; over a running tool it waits — a side remark never kills a build", () => {
    expect(spokenIntent("No, the other file", "writing")).toEqual({
      kind: "send",
      now: true,
    });
    expect(spokenIntent("and check the logs too", "tool")).toEqual({
      kind: "send",
      now: false,
    });
    expect(spokenIntent("hello", "idle")).toEqual({ kind: "send", now: false });
  });
});
