import { describe, expect, test } from "bun:test";
import { judgeRemoteForward, judgeStdioForward } from "./verify";

describe("judgeStdioForward", () => {
  test("an opened channel the far end closed: exit 0", () => {
    expect(
      judgeStdioForward({ exitCode: 0, stderr: "", timedOut: false }),
    ).toEqual({ kind: "opened" });
  });

  test("permitted, nothing listening", () => {
    expect(
      judgeStdioForward({
        exitCode: 255,
        stderr:
          "channel 0: open failed: connect failed: Connection refused\nstdio forwarding failed\n",
        timedOut: false,
      }),
    ).toEqual({ kind: "nothing-listening" });
  });

  test("prohibited by sshd, whatever the exit", () => {
    expect(
      judgeStdioForward({
        exitCode: 255,
        stderr:
          "channel 0: open failed: administratively prohibited: open failed\nstdio forwarding failed\n",
        timedOut: false,
      }),
    ).toEqual({ kind: "prohibited" });
  });

  test("ssh's own failures, and a hang, are failures — never a verdict on the forward", () => {
    expect(
      judgeStdioForward({
        exitCode: 255,
        stderr: "equin-link@box: Permission denied (publickey).\n",
        timedOut: false,
      }),
    ).toMatchObject({ kind: "failed", failure: "auth" });
    expect(
      judgeStdioForward({ exitCode: null, stderr: "", timedOut: true }),
    ).toMatchObject({ kind: "failed", failure: "timeout" });
  });
});

describe("judgeRemoteForward", () => {
  test("permitlisten refused the listen: denied, whatever the exit", () => {
    expect(
      judgeRemoteForward({
        exitCode: 255,
        stderr: "Error: remote port forwarding failed for listen port 49151\n",
        timedOut: false,
      }),
    ).toEqual({ kind: "denied" });
  });

  test("ssh still up at the bound, or a clean exit: granted", () => {
    expect(
      judgeRemoteForward({ exitCode: null, stderr: "", timedOut: true }),
    ).toEqual({ kind: "granted" });
    expect(
      judgeRemoteForward({ exitCode: 0, stderr: "", timedOut: false }),
    ).toEqual({ kind: "granted" });
  });

  test("ssh's own failure is a failure, not a verdict", () => {
    const v = judgeRemoteForward({
      exitCode: 255,
      stderr: "root@h: Permission denied (publickey).\n",
      timedOut: false,
    });
    expect(v.kind).toBe("failed");
  });
});
