import { describe, expect, test } from "bun:test";
import { judgeBrokenRequest, judgeEarlyExit } from "./request";

describe("judgeBrokenRequest", () => {
  test("the port refusing the connection is the site not listening", () => {
    expect(
      judgeBrokenRequest(
        "channel 2: open failed: connect failed: Connection refused\n",
        "socket closed",
      ),
    ).toEqual({
      kind: "no-answer",
      reason: "refused",
      message: "socket closed",
    });
  });

  test("a prohibited forward is ssh's: forwarding-refused", () => {
    const log =
      "channel 2: open failed: administratively prohibited: open failed\n";
    expect(judgeBrokenRequest(log, "socket closed")).toMatchObject({
      kind: "ssh-failed",
      failure: "forwarding-refused",
      stderr: log,
    });
  });

  test("nothing in ssh's log: a closed connection, both texts kept", () => {
    expect(judgeBrokenRequest("", "socket closed")).toEqual({
      kind: "no-answer",
      reason: "closed",
      message: "socket closed",
    });
  });
});

describe("judgeEarlyExit", () => {
  test("ssh's own words name the failure", () => {
    expect(
      judgeEarlyExit("equin-link@box: Permission denied (publickey).\n", false),
    ).toMatchObject({ kind: "ssh-failed", failure: "auth" });
    expect(
      judgeEarlyExit("Host key verification failed.\n", false),
    ).toMatchObject({ kind: "ssh-failed", failure: "host-key-mismatch" });
  });

  test("our own deadline is a timeout whatever ssh said", () => {
    expect(judgeEarlyExit("", true)).toMatchObject({
      kind: "ssh-failed",
      failure: "timeout",
    });
  });
});
