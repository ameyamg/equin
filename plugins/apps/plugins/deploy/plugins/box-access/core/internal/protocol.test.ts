import { describe, expect, test } from "bun:test";
import {
  encodeApproversChange,
  encodeInspectRequest,
  splitInspectStderr,
} from "./protocol";
import { INSPECT_EXIT_TRAILER } from "./constants";

describe("encodeInspectRequest", () => {
  test("v1, the conversation, the command as base64 of its UTF-8", () => {
    const line = encodeInspectRequest({
      conversationId: "conv-1-abc",
      command: "journalctl -u 'equin@website' | grep é",
    });
    const [v, conv, b64] = line.split(" ");
    expect(v).toBe("v1");
    expect(conv).toBe("conv-1-abc");
    expect(Buffer.from(b64!, "base64").toString("utf8")).toBe(
      "journalctl -u 'equin@website' | grep é",
    );
    expect(line.split(" ")).toHaveLength(3);
  });
  test("no conversation is '-'", () => {
    expect(
      encodeInspectRequest({ conversationId: undefined, command: "ls" }),
    ).toBe("v1 - bHM=");
  });
  test("refuses a conversation id the box would not parse, and an empty command", () => {
    expect(() =>
      encodeInspectRequest({ conversationId: "a b", command: "ls" }),
    ).toThrow("conversation id");
    expect(() =>
      encodeInspectRequest({ conversationId: undefined, command: "  " }),
    ).toThrow("empty command");
  });
});

describe("splitInspectStderr", () => {
  test("takes the trailer off and reads the exit code", () => {
    expect(
      splitInspectStderr(`grep: nothing\n\n${INSPECT_EXIT_TRAILER}1\n`),
    ).toEqual({ stderr: "grep: nothing", exitCode: 1 });
    expect(splitInspectStderr(`\n${INSPECT_EXIT_TRAILER}0\n`)).toEqual({
      stderr: "",
      exitCode: 0,
    });
  });
  test("no trailer is a null exit code, stderr untouched", () => {
    expect(splitInspectStderr("equin-inspect: no command\n")).toEqual({
      stderr: "equin-inspect: no command\n",
      exitCode: null,
    });
  });
});

describe("encodeApproversChange", () => {
  test("approvers, then the auth as base64 of its JSON, matching window-shell's route", () => {
    const auth = {
      statement: '{"kind":"approvers.change","reason":"é"}',
      credentialId: "cred-1",
      clientDataJSON: "e30",
      authenticatorData: "AA",
      signature: "AA",
    };
    const line = encodeApproversChange(auth);
    expect(line).toMatch(/^approvers [A-Za-z0-9+/=]+$/);
    const b64 = line.split(" ")[1]!;
    expect(JSON.parse(Buffer.from(b64, "base64").toString("utf8"))).toEqual(
      auth,
    );
  });
});
