import { describe, expect, test } from "bun:test";
import {
  envName,
  readEnv,
} from "@plugins/infra/plugins/launcher/plugins/env-names/core";
import { withEnv } from "@plugins/infra/plugins/launcher/plugins/env-names/core/testing";
import { spawnCaptured } from "@plugins/infra/plugins/spawn/core";
import { takeCallDeadline } from "./call-deadline";

describe("takeCallDeadline", () => {
  test("no deadline in the call: null", async () => {
    await withEnv({ CALL_DEADLINE: undefined }, () => {
      expect(takeCallDeadline()).toBeNull();
    });
  });

  test("returns the deadline and removes it from this process's env", async () => {
    await withEnv({ CALL_DEADLINE: "1797263753000" }, () => {
      expect(takeCallDeadline()).toBe(1797263753000);
      expect(readEnv("CALL_DEADLINE")).toBeUndefined();
      expect(takeCallDeadline()).toBeNull();
    });
  });

  test("a child spawned after the take does not inherit it", async () => {
    await withEnv({ CALL_DEADLINE: "1797263753000" }, async () => {
      takeCallDeadline();
      const child = await spawnCaptured(
        ["sh", "-c", `printf '[%s]' "$${envName("CALL_DEADLINE")}"`],
        { timeoutMs: 30_000 },
      );
      expect(child.stdout).toBe("[]");
    });
  });

  test("a value that is no instant throws", async () => {
    await withEnv({ CALL_DEADLINE: "soon" }, () => {
      expect(() => takeCallDeadline()).toThrow(/not an epoch-ms instant/);
    });
  });
});
